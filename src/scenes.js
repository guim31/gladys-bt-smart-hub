// -----------------------------------------------------------------------------
// Scene action handlers (manifest `scene_actions`, Gladys 5.1+). Read only:
// `read_hub` reads the Smart Hub at once and gives its figures to the next
// steps of the scene (devices connected, followed devices present). A failure
// throws an ActionFailure (red in Gladys).
// -----------------------------------------------------------------------------

export const SCENE_ACTIONS = {
  async read_hub(hub) {
    return hub.readNow();
  },
};
