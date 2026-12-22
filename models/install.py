#!/usr/bin/env python3
"""Stage explicit, hash-checked packs for the static editor. Not needed at runtime."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1] / "web" / "providers"
ORT = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.3/dist/"
SLIM = "https://huggingface.co/Xenova/slimsam-77-uniform/resolve/5850ab45f587c112167512ffef949107115e26a0/onnx/"
CHECKPOINT = "https://huggingface.co/Zigeng/SlimSAM-uniform-77/resolve/79c09c1ce6b4ae51f00634ed171d9b8e888f6911/model.safetensors"
GAN = "https://huggingface.co/andraniksargsyan/migan/resolve/406830d0fa60666da0071c342ad2fbc8f30c5c64/"
RAW = "https://raw.githubusercontent.com/"
RUNTIME = {
    "ort.wasm.min.js": "4043d2deda6a2e2fc783afc2b06d984068808181b88d451862c1230c433fce7a",
    "ort-wasm-simd-threaded.mjs": "5687566b1bc1c8cf628d76c2ddb16b2a3b81a7997273d4666564880495088e57",
    "ort-wasm-simd-threaded.wasm": "be0e129949062ad50290ef94683fac8be5bb6156f709e030b7a5f1661a2f6c17",
}
NOTICES = {
    "ORT-MIT": ("microsoft/onnxruntime/v1.24.3/LICENSE", "2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c"),
    "ORT-NOTICES": ("microsoft/onnxruntime/v1.24.3/ThirdPartyNotices.txt", "0e07b95f3a8d6230037707c5c4a2b554d12c4cb67369669ac255635528ffcee2"),
    "MI-GAN-MIT": ("Picsart-AI-Research/MI-GAN/main/LICENSE-WEIGHTS", "674e33456b8d03693b84ab305aa7372d93c91e68b234651b0adad106d518e6eb"),
    "SLIMSAM-APACHE": ("facebookresearch/segment-anything/main/LICENSE", "c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4"),
}
ENCODER = "vision_encoder_quantized.onnx"
SLICED = "vision_encoder_sliced.onnx"
DECODER = "prompt_encoder_mask_decoder_quantized.onnx"
PROMPT = "prompt_box_decoder.onnx"
FORMAT = 2
REPAIR = "migan_pipeline_v2.onnx"
HASH = {
    ENCODER: "cce23c7b2e5d4f330932738fb67ba518e04b0d99ccdd1cccd22a7da4e01f2971",
    SLICED: "54a76c3e16a0d4b9514b5aeb9901e8d96cf6d047be0055dc82283e185cdcd474",
    DECODER: "cb90b279f549d2cab7fd6e20c38522438c65d84bdcca3d2a764cff7d857fdce2",
    PROMPT: "c485ad84a178d91738bfffdc164f629fc120ede56f6c1e81b4f2b7a206bb1975",
    REPAIR: "6f1f3530a1a2324b19752018ce756088b07973cda8d7d890034ace5c8a48c40b",
}
PACKS = {"segment": [SLICED, PROMPT], "repair": [REPAIR]}


def checked(name, data, digest):
    if sha256(data).hexdigest() != digest:
        raise ValueError(f"SHA-256 mismatch for {name}; refusing this installation")
    return data


def read(source, name, url, digest):
    if source is not None:
        return checked(name, (source / name).read_bytes(), digest)
    print(f"Downloading {name} …", flush=True)
    with urlopen(url, timeout=120) as response:
        return checked(name, response.read(32 << 20), digest)


def prompt_span(source):
    # Only the four adjacent 1x256 float32 rows. The row range includes the
    # 8-byte header length word and the 36,128-byte safetensors JSON header.
    start, length = 16290280, 4096
    if source:
        with (source / 'model.safetensors').open('rb') as checkpoint:
            checkpoint.seek(start)
            data = checkpoint.read(length)
    else:
        print("Downloading SlimSAM prompt embeddings …", flush=True)
        request = Request(CHECKPOINT, headers={'Range': f'bytes={start}-{start + length - 1}'})
        with urlopen(request, timeout=120) as response:
            if response.status == 200:
                response.read(start)  # Origin ignored Range.
            data = response.read(length)
    return checked("prompt embeddings", data, "c01d07c4467c26cd75c13e967e7407af45a58797032bd9380916f222f3abf824")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packs", choices=list(PACKS), nargs="+")
    parser.add_argument("--runtime", type=Path, help="local onnxruntime-web/dist instead of CDN")
    parser.add_argument("--models", type=Path, help="local ONNX files instead of Hugging Face")
    parser.add_argument("--notices", type=Path, help="local notice files instead of GitHub")
    args = parser.parse_args()
    runtime, weights = ROOT / "runtime", ROOT / "weights"
    runtime.mkdir(exist_ok=True)
    weights.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=ROOT) as stage:
        tmp = Path(stage)
        files = {}

        def stage_file(dest, data):
            staged = tmp / dest.name
            staged.write_bytes(data)
            files[dest] = staged

        for name, digest in RUNTIME.items():
            stage_file(runtime / name, read(args.runtime, name, ORT + name, digest))
        for name, (path, digest) in NOTICES.items():
            stage_file(runtime / name, read(args.notices, name, RAW + path, digest))
        for pack in set(args.packs):
            for name in PACKS[pack]:
                if name == SLICED and not (args.models and (args.models / name).is_file()):
                    from slice_attention import slice_encoder
                    original = read(args.models, ENCODER, SLIM + ENCODER, HASH[ENCODER])
                    data = checked(name, slice_encoder(original), HASH[name])
                elif name == PROMPT and not (args.models and (args.models / name).is_file()):
                    from box_decoder import extend_decoder
                    original = read(args.models, DECODER, SLIM + DECODER, HASH[DECODER])
                    data = checked(name, extend_decoder(original, prompt_span(args.models)), HASH[name])
                else:
                    url = (GAN if name == REPAIR else SLIM) + name
                    data = read(args.models, name, url, HASH[name])
                stage_file(weights / name, data)
        stage_file(runtime / "PACKS.txt", Path(__file__).with_name("NOTICES.md").read_bytes())
        for dest, staged in files.items():
            staged.replace(dest)

        def ready(name):
            path = weights / name
            return path.is_file() and sha256(path.read_bytes()).hexdigest() == HASH[name]

        installed = [p for p, names in PACKS.items() if all(map(ready, names))]
        marker = tmp / "installed.json"
        marker.write_text(json.dumps({"version": FORMAT, "packs": installed}) + "\n", encoding="utf-8")
        marker.replace(weights / marker.name)
    print("Local packs:", ", ".join(installed))


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    try:
        main()
    except (OSError, ValueError, ImportError) as exc:
        raise SystemExit(f"Pack installation failed: {exc}") from None
