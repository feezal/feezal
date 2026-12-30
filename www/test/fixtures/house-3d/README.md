# House 3D test fixtures

- `homes.js` builds the test houses as `.sh3d` archives in memory. The synthetic house and all models in it
  are written for these tests (MIT, like feezal).
- `user-guide-example.xml` is the `Home.xml` of `userGuideExample.sh3d`, the example home of the Sweet Home 3D
  user guide, by **eTeks / Sweet Home 3D**, distributed under the Creative Commons Attribution licence (CC BY)
  — <https://www.sweethome3d.com/examples/userGuideExample.sh3d>. It is unchanged. Only this file is used: the
  3D models of the original archive are not included; the tests replace every model with a plain box
  (`homeWithBoxes()` in `homes.js`).
- `railing.js`: a railing whose front is one outline around all its gaps, as an OBJ text. Written here.
- `pictures.js`: a room with pictures on its walls — a GLB with images inside, made of plain colours. Written here.
- `bins.glb`: a small house with three refuse bins and a heap of yellow bags in its garden, exported from SourHouse3D
  (*3D house for feezal*). Made for these tests, from the models its catalogue generates.
- `awning-0.glb`, `awning-40.glb`, `awning-100.glb`: the same small house with an awning over its terrace door, drawn 0, 40 and
  100 % out; exported and made like `bins.glb`. Every export has ids of its own.
