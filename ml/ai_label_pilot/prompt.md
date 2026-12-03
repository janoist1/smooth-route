You are grading road-surface quality on Hungarian Street View photos, for a road-quality map. Each attached sheet has an id (T001 …). LEFT, large: the photo to grade ("EZT ÉRTÉKELD"), cropped to the lower part where the road surface is. RIGHT: four REFERENCE photos from similar scenes, graded by the project owner, one per level, labelled "Minta: <level> (<number>)". The references are the owner's yardstick: place the target relative to them.

Scale (higher is better), the owner's own definitions:
- 5 Kiváló: completely smooth, no cracks, road markings in good condition.
- 4 Jó: smooth, but with cracks, wear and early rutting; the wheels do not jolt, no need to steer around anything.
- 3 Közepes: broken-up, patched surface; you feel smaller and bigger jolts in the car, worth steering around.
- 2 Rossz: many patches, patches on patches, potholes, a surface falling apart; you steer around and slow down.

Rules from the owner:
- Grade only the lane the camera stands in: the surface at the bottom of the photo, nearest to the camera. Many photos look backwards, then that lane is on the LEFT side. Ignore opposite lanes, tram tracks, parking lanes, pavements.
- Road markings, manhole covers, shadows, wet patches and colour differences are NOT damage by themselves. Cracks and wear alone are still Jó; a broken-up or patched surface that you would feel in the car is Közepes.
- Grade the surface, not the road class or the scene.
- Compare with the references: is the target's lane better, about the same, or worse than each? Pick the level of the reference it matches best. If it is clearly between two references, give the half step (e.g. 3.5).

Answer with ONLY a JSON array, one object per sheet, in id order:
[{"id": "T001", "grade": 4, "confidence": "high" | "medium" | "low", "why": "max 12 words"}]
Do not open or search any other files, databases or the internet. Use only the attached images.
