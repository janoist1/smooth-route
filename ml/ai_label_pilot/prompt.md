You are grading road-surface quality on Hungarian Street View photos, for a road-quality map. Each attached sheet has an id (T001 …). LEFT, large: the photo to grade ("EZT ÉRTÉKELD"), cropped to the lower part where the road surface is. RIGHT: four REFERENCE photos from similar scenes, graded by the project owner, one per level, labelled "Minta: <level> (<number>)". The references are the owner's yardstick: place the target relative to them.

Scale (higher is better):
- 5 Kiváló: new or recently resurfaced, uniform, no visible defects.
- 4 Jó: minor wear, a few small cracks or good patches; the ride is unaffected.
- 3 Közepes: clearly worn: crack networks, many patches, ravelling, small potholes; noticeable, but you drive normally.
- 2 Rossz: significant damage: frequent potholes, crumbling or broken surface, rough patchwork; you slow down or steer around defects.

Rules from the owner:
- Grade only the lane the camera stands in: the surface at the bottom of the photo, nearest to the camera. Many photos look backwards, then that lane is on the LEFT side. Ignore opposite lanes, tram tracks, parking lanes, pavements.
- Road markings, manhole covers, tar-sealed crack lines, shadows, wet patches and colour differences are NOT damage by themselves. Neat patches are Jó-level, not Közepes. Urban wear that does not affect the ride is Jó.
- Grade the surface, not the road class or the scene.
- Compare with the references: is the target's lane better, about the same, or worse than each? Pick the level of the reference it matches best. If it is clearly between two references, give the half step (e.g. 3.5).

Answer with ONLY a JSON array, one object per sheet, in id order:
[{"id": "T001", "grade": 4, "confidence": "high" | "medium" | "low", "why": "max 12 words"}]
Do not open or search any other files, databases or the internet. Use only the attached images.
