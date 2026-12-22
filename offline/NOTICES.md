# Pocket picker · optional third-party components

SamKit, Copyright 2024 SAMKit Contributors. Apache License 2.0 (see LICENSE.txt).
https://github.com/john-rocky/SamKit/tree/a4f7866c0b009628ece6c0c3e72a86ece0405463
Peelroom stages only the Swift MobileSAM path, adds a conditional compilation
guard, and silences diagnostic prints to preserve the CLI's JSON channel.

MobileSAM (Chaoning Zhang et al.), derived from Segment Anything.
Model: Apache License 2.0 (see LICENSE.txt).
https://github.com/ChaoningZhang/MobileSAM/blob/master/app/README.md#license
Core ML conversion and prompt encoder parameters supplied by SamKit:
https://github.com/john-rocky/SamKit/releases/download/v1.0.0/MobileSAM.zip
Peelroom compiles the two model packages using Apple's Core ML compiler;
it does not retrain the models or modify the parameters.
