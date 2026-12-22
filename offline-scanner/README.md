# Material scanner (iPolutWise)

Take a photo of a room and every surface is colour-coded by material, with a legend showing how much of the photo is plastic, fabric, wood, metal, glass, paper, painted wall, ceiling, floor, stone and plants.

How it works:
1. **MaskFormer** (Meta, `facebook/maskformer-resnet50-ade20k-full`, 8-bit ONNX) splits the photo into regions and names each one from 847 scene classes (desk, wall, laptop, curtain, poster...).
2. `materials.js` maps each class to its usual material. Edit it to change any mapping.
3. The legend counts the share of each material; plastic and fabric are the microplastic-relevant ones.

Photo first, then process: there is no live feed, so a phone does the heavy work once per picture.
The model weights and runtime (about 67 MB) are not in this repo. Without them, the page downloads transformers.js 4.3.2 from jsDelivr and the model from Hugging Face, so it needs internet. To run fully offline, copy the `lib/`, `models/` and `ort/` folders from the full `object-detector` copy into this folder; they are ignored by git.

## Run it
- Mac: double-click `run.command` (or `bash run.command`). Chrome opens http://localhost:8765.
- Phone on the same Wi-Fi: open the second address the script prints, then tap Take photo.

## Files
- `index.html`, `app.js`: photo input, colour overlay, legend, tap-to-identify
- `worker.js`: loads and runs MaskFormer off the main thread
- `materials.js`: class to material mapping and colours
- `models/`, `ort/`, `lib/`: optional local weights and runtime, not in git
