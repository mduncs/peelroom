"""Restore learned box prompts to the pinned point-only SlimSAM export.

The first two embeddings in the verified four-vector span must exactly match
the decoder's own positive/negative vectors. Append the other two vectors for
the corners. SAM pads point-only prompts with one "not a point" token, but
not box prompts. Accept one prompt set at a time, as in the web worker.
"""


def extend_decoder(data, embeddings):
    import onnx
    import numpy as np
    from onnx import TensorProto, helper, numpy_helper

    model = onnx.load_model_from_string(data)
    graph = model.graph
    initial = {i.name: i for i in graph.initializer}
    weights = np.frombuffer(embeddings, dtype='<f4').reshape(4, 1, 1, 1, 256)
    for row, name in enumerate(('onnx::Add_1927', 'onnx::Add_1929')):
        if not np.array_equal(numpy_helper.to_array(initial[name]), weights[row]):
            raise ValueError("Prompt weights do not match this decoder.")
    extra = []

    def const(name, values, dtype=TensorProto.INT64):
        key = 'box_' + name
        graph.initializer.append(helper.make_tensor(key, dtype, [len(values)], values))
        return key

    def op(name, kind, inputs, **attrs):
        key = 'box_' + name
        extra.append(helper.make_node(kind, inputs, [key], name=key, **attrs))
        return key

    old = '/prompt_encoder/Where_3_output_0'
    active = old
    for idx in (2, 3):
        corner = 'box_corner_' + str(idx)
        graph.initializer.append(numpy_helper.from_array(weights[idx], corner))
        tag = const('label_' + str(idx), [float(idx)], TensorProto.FLOAT)
        keep = op('at_' + str(idx), 'Equal', ['/prompt_encoder/Unsqueeze_5_output_0', tag])
        added = op('add_' + str(idx), 'Add', [active, corner])
        active = op('choose_' + str(idx), 'Where', [keep, added, active])

    axis = const('axis', [2])
    shape = op('shape', 'Shape', ['input_labels'])
    count = op('count', 'Gather', [shape, axis], axis=0)
    full = op('padded', 'Add', [count, const('one', [1])])
    top = op('max', 'ReduceMax', ['input_labels'], keepdims=0)
    box = op('present', 'Div', [top, const('three', [3])])
    length = op('length', 'Sub', [full, box])
    tokens = op('prompts', 'Slice', [active, const('zero', [0]), length, axis])
    nodes = []
    for node in graph.node:
        for i, key in enumerate(node.input):
            if key == old:
                node.input[i] = tokens
        nodes.append(node)
        if old in node.output:
            nodes.extend(extra)
    del graph.node[:]
    graph.node.extend(nodes)
    onnx.checker.check_model(model)
    return model.SerializeToString()
