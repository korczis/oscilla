// E057: the one list of Chromium launch arguments of every capture script that renders pixels
// (the visual references and the social assets). A capture passes it to `chromium.launch`
// and never declares a list of its own, so a raster-affecting flag (for example
// --disable-partial-raster, which removes a frame-timing dependent second raster state) is
// added here once and reaches every capture. tests/unit/visual-launch-args.test.mjs refuses a
// capture script whose launch call names another list.
export const LAUNCH_ARGS = Object.freeze(['--autoplay-policy=no-user-gesture-required']);
