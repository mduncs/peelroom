"""Partition the verified SlimSAM encoder's global attention by query, not key.
Each row sees all 4,096 keys in their original order. No learned parameters change.
The caller checks the exact input and output file hashes.
"""


def slice_encoder(data):
    try:
        import onnx
        from onnx import TensorProto, helper
    except ImportError:
        raise ImportError("segment needs onnx==1.23.2 for conversion; see models/README.md")

    net = onnx.load_model_from_string(data)
    parts = 16
    rows = 64 // parts
    for name, shape in [('small5', [-1, rows, 64, 64, 64]), ('small3', [-1, rows * 64, 4096])]:
        net.graph.initializer.append(helper.make_tensor(name, TensorProto.INT64, [len(shape)], shape))
    nodes = list(net.graph.node)
    for layer in (2, 5, 8, 11):
        prefix = f'/vision_encoder/layers.{layer}/attn/'
        block = {n.name[len(prefix):]: n for n in nodes if n.name.startswith(prefix)}
        skip = {prefix + n for n in ('MatMul', 'Reshape_5', 'Add_2', 'Add_3', 'Reshape_6',
                                      'Softmax', 'Cast_14', 'Cast_15', 'MatMul_1')}
        assert all(block[n].attribute[0].i == TensorProto.FLOAT for n in ['Cast_14', 'Cast_15'])
        assert block['Softmax'].attribute[0].i == -1
        q, k = block['MatMul'].input
        v = block['MatMul_1'].input[1]
        rh, rw = (block[n].input[1] for n in ('Add_2', 'Add_3'))
        replacement = []

        def part(x, i):
            return f'{prefix}local_{x}_{i}'

        for x, key in [(q, 'q'), (rh, 'h'), (rw, 'w')]:
            replacement.append(helper.make_node('Split', [x], [part(key, i) for i in range(parts)],
                                                axis=1, name=prefix + 'split_' + key))
        for i in range(parts):
            def op(name, a, b=None, **kw):
                out = part(name, i)
                replacement.append(helper.make_node(name.split('_')[0], [a, b] if b else [a],
                                                    [out], name=out, **kw))
                return out

            xy = op('MatMul_QK', part('q', i), k)
            xy = op('Reshape_to5', xy, 'small5')
            xy = op('Add_H', xy, part('h', i))
            xy = op('Add_W', xy, part('w', i))
            xy = op('Reshape_to3', xy, 'small3')
            xy = op('Softmax', xy, axis=-1)
            op('MatMul_weights', xy, v)
        replacement.append(helper.make_node('Concat', [part('MatMul_weights', i) for i in range(parts)],
                                            list(block['MatMul_1'].output), axis=1, name=prefix + 'join'))
        new = []
        for node in nodes:
            if node.name == prefix + 'MatMul_1':
                new.extend(replacement)
            if node.name not in skip:
                new.append(node)
        nodes = new
    del net.graph.node[:]
    net.graph.node.extend(nodes)
    onnx.checker.check_model(net)
    return net.SerializeToString()
