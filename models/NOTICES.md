# Optional local packs

This file accompanies installed packs as runtime/PACKS.txt. Keep it and the
adjacent license and notice files with copies of the corresponding assets.
The base editor includes no model or inference-runtime payload.

* ONNX Runtime Web 1.24.3 by Microsoft: MIT (ORT-MIT), plus ORT-NOTICES.
  https://github.com/microsoft/onnxruntime/tree/v1.24.3
* Segment: SlimSAM-77-uniform by Chen et al., derived from Segment Anything.
  ONNX export by Xenova. Apache-2.0 (SLIMSAM-APACHE).
  https://huggingface.co/nielsr/slimsam-77-uniform
  https://huggingface.co/Xenova/slimsam-77-uniform/tree/5850ab45f587c112167512ffef949107115e26a0
  MODIFIED by Peelroom: vision_encoder_sliced.onnx splits the global attention
  operations of vision_encoder_quantized.onnx into groups of query rows.
  MODIFIED by Peelroom: prompt_box_decoder.onnx adds the learned corner
  vectors and box-aware token length to prompt_encoder_mask_decoder_quantized.onnx.
  Matching prompt weights: SlimSAM-uniform-77, Apache-2.0 (SLIMSAM-APACHE).
  https://huggingface.co/Zigeng/SlimSAM-uniform-77/tree/79c09c1ce6b4ae51f00634ed171d9b8e888f6911
* Repair: MI-GAN, Picsart AI Research (PAIR), MIT weight grant (MI-GAN-MIT).
  https://github.com/Picsart-AI-Research/MI-GAN/blob/main/LICENSE-WEIGHTS
  https://huggingface.co/andraniksargsyan/migan/blob/406830d0fa60666da0071c342ad2fbc8f30c5c64/migan_pipeline_v2.onnx
  The grant is for released weights, not the training stack. See also the
  upstream question about the distillation teacher:
  https://github.com/Picsart-AI-Research/MI-GAN/issues/25
