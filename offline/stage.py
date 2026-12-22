"""Stage optional MobileSAM resources for both Apple targets. No runtime fetch."""
import argparse
import hashlib
from pathlib import Path
import shutil
from subprocess import run
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
WORK = HERE / ".scratch.noindex"
OUTPUT = HERE / "generated"
SAMKIT = "https://raw.githubusercontent.com/john-rocky/SamKit/a4f7866c0b009628ece6c0c3e72a86ece0405463/"
ARCHIVE = "https://github.com/john-rocky/SamKit/releases/download/v1.0.0/MobileSAM.zip"
PINS = {
    "MobileSAM.zip": "0d8d48cb90a48cd860cc3105f54fdeca2a3cb75876a7c936e7243221e3f24681",
    "samkit/LICENSE": "1ba305ea4c5f290bbb6dd652cb0bfa25f3656703e7bd3aa748f1a62a58e5b555",
    "samkit/SamSession.swift": "9307f929243addec194a0816d523684334ee489810c93b20f16130ad6cd487fe",
    "samkit/Preprocessor.swift": "c7b1b4b6e37fb3db931dd5fa472a1d0d78280676e5c3ff4ee1e4f11b8c768eb4",
    "samkit/Postprocessor.swift": "75b7a6188ba1f40cee6e9a556f0eb04f3cff11883682f92dc5be342c65d93f64",
    "samkit/PromptEncoder.swift": "1563701bf14a2b435f86c78faf64d2c81b76be5e657f16e8ea2d3ee6978f3f4a",
}


def upstream(name):
    if name == "MobileSAM.zip":
        return ARCHIVE
    if name == "samkit/LICENSE":
        return SAMKIT + "LICENSE"
    return SAMKIT + "runtime/apple/Sources/SAMKit/" + Path(name).name


def verified_inputs(cache):
    root = cache or WORK / "inputs"
    for name, digest in PINS.items():
        path = root / name
        candidate = path
        if not path.is_file():
            if cache:
                raise SystemExit(f"Missing offline input: {path}")
            path.parent.mkdir(parents=True, exist_ok=True)
            candidate = path.with_suffix(".download")
            run(["curl", "-q", "--proto", "=https", "--retry", "2", "-fsSL",
                 "-o", str(candidate), upstream(name)], check=True)
        if hashlib.sha256(candidate.read_bytes()).hexdigest() != digest:
            raise SystemExit(f"SHA-256 mismatch: {candidate}")
        if candidate != path:
            candidate.replace(path)
    return root


def guarded_source(path):
    # SamKit writes timings and model details to stdout even in release builds.
    source = path.read_text(encoding="utf-8")
    if "print(" in source:
        source = source.replace("print(", "discardDiagnostic(")
        source += "\nprivate func discardDiagnostic(_ message: @autoclosure () -> String) {}\n"
    return ("// Modified by Peelroom: conditional build; diagnostics muted. See Pocket/NOTICES.md.\n"
            "#if PEELROOM_POCKET\n" + source + "\n#endif\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, help="use only verified inputs from this directory (no network)")
    root = verified_inputs(parser.parse_args().cache)
    resources = OUTPUT / "Pocket"
    sources = OUTPUT / "Sources"
    resources.mkdir(parents=True, exist_ok=True)
    sources.mkdir(parents=True, exist_ok=True)
    packages = WORK / "packages"
    with ZipFile(root / "MobileSAM.zip") as archive:
        archive.extractall(packages)
    for part in ("encoder", "decoder"):
        package = packages / f"mobile_sam_{part}.mlpackage"
        run(["xcrun", "coremlcompiler", "compile", str(package), str(resources)], check=True)
    shutil.copyfile(packages / "mobile_sam_prompt_encoder_weights.json",
                    resources / "mobile_sam_prompt_encoder_weights.json")
    shutil.copyfile(root / "samkit/LICENSE", resources / "LICENSE.txt")
    shutil.copyfile(HERE / "NOTICES.md", resources / "NOTICES.md")
    for name in PINS:
        if name.endswith(".swift"):
            (sources / Path(name).name).write_text(guarded_source(root / name), encoding="utf-8")
    print("Pocket picker staged in offline/generated. Regenerate the Apple project before building.")


if __name__ == "__main__":
    main()
