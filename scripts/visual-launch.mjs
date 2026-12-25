// E057: the one list of Chromium launch arguments of every capture script that renders pixels
// (the visual references and the social assets). A capture passes it to `chromium.launch`
// and never declares a list of its own, so a raster-affecting flag is added here once and
// reaches every capture. tests/unit/visual-launch-args.test.mjs refuses a capture script whose
// launch call names another list, and a list without the flag below.
//
// --disable-partial-raster (E079): with partial raster on, Chromium redraws a tile it has
// already drawn only inside the rect a later change invalidates, and keeps the old pixels
// around it. A curve cut by such a rect is antialiased otherwise than in a tile drawn whole, and
// which tiles are redrawn that way depends on frame timing. So one unchanged page had many
// pictures: most a few faint pixels apart, and now and then one with 34 px and 800 faint ones off
// on four knobs' pointers and rings, which failed SYN desktop-bay-light on CI. With the flag
// every tile that is drawn is drawn whole.
export const LAUNCH_ARGS = Object.freeze(['--autoplay-policy=no-user-gesture-required',
  '--disable-partial-raster']);
