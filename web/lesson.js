import './peelroom.js';

// A host can teach an action with the same commands the user invokes.
// The element doesn't share the visitor's ordinary project library.
const card = document.querySelector('peel-room');
const button = document.querySelector('#action');
const note = document.querySelector('#note');
try {
  const desk = await card.ready;
  let state, donor, originals;
  function explain() {
    const { layers } = desk.inspect();
    const source = layers.find((l) => l.id === donor);
    const added = layers.at(-1);
    if (source?.activeMask) {
      note.textContent = 'Drag the tinted glasses from the cat to the sun.';
      button.textContent = 'Show me';
      state = 'copy';
    } else if (
      source &&
      layers.length === originals.size + 1 &&
      added.type === 'image' &&
      !originals.has(added.id)
    ) {
      const yes = Math.abs(added.x - 530) < 250 && Math.abs(added.y - 308) < 175;
      note.textContent = yes
        ? 'The cat kept its pair. Export Frame for just the postcard.'
        : 'Move the new pair over the sun. The cat keeps its own.';
      button.textContent = yes ? 'Preview' : 'Fit all';
      state = yes ? 'export' : 'fit';
    } else {
      note.textContent = 'Save a project file to keep your work.';
      button.textContent = 'Practice';
      state = 'again';
    }
    button.disabled = false;
  }
  async function load() {
    await desk.menu('practice');
    const { layers } = desk.inspect();
    if (!layers.at(-1)?.activeMask) {
      if (originals) return explain();
      throw Error('The practice selection could not be loaded.');
    }
    originals = new Set(layers.map((l) => l.id));
    donor = layers.at(-1).id;
    explain();
  }
  await load();
  card.addEventListener('peelroom:change', explain);
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      if (state === 'again') return await load();
      if (state !== 'copy') return await desk.menu(state);
      // Measure the selected pixels in an independent document. Commit the
      // actual move as one gesture so Undo immediately returns to the mask.
      const project = desk.project({ history: false }),
        before = desk.inspect().revision;
      const act = { op: 'lift', mode: 'copy', id: donor, front: true };
      const dry = await desk.run({ project, picker: 'basic', steps: [act], outputs: [] });
      if (!dry.ok) throw Error(dry.error);
      const subject = dry.layers.at(-1);
      if (desk.inspect().revision !== before) return;
      await desk.edit({ ...act, dx: 516 - subject.x, dy: 316 - subject.y });
    } catch (error) {
      note.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
} catch (e) {
  note.textContent = e.message;
}
