import './peelroom.js';
const button = document.querySelector('#transfer'),
  note = document.querySelector('#note');
try {
  const [source, poster] = await Promise.all([
    document.querySelector('#source').ready,
    document.querySelector('#poster').ready,
  ]);
  const cat = source.inspect().layers.find((l) => l.name === 'Vacation mode');
  if (cat) await source.edit({ op: 'select', ids: [cat.id] });
  const job = await poster.run({
    steps: [
      { op: 'frame', x: 0, y: 0, width: 900, height: 1100 },
      {
        op: 'shape',
        name: 'Cloud nine',
        shape: 'rect',
        width: 900,
        height: 1100,
        fill: '#c9c5ff',
        locked: true,
      },
      {
        op: 'shape',
        name: 'Sun',
        shape: 'ellipse',
        width: 746,
        height: 746,
        x: 450,
        y: 682,
        fill: '#ff6a3e',
      },
      {
        op: 'caption',
        text: 'OFF DUTY',
        name: 'Headline',
        font: 'Anton',
        fontSize: 210,
        x: 450,
        y: 171,
        fill: '#191826',
        outlineWidth: 0,
        italic: true,
      },
      {
        op: 'shape',
        name: 'Light',
        shape: 'spark',
        width: 102,
        height: 142,
        x: 139,
        y: 442,
        fill: '#fffad9',
        rotation: -15,
      },
      {
        op: 'shape',
        name: 'Flash',
        shape: 'spark',
        width: 75,
        height: 100,
        x: 772,
        y: 855,
        fill: '#fffad9',
        rotation: 15,
      },
      { op: 'title', title: 'Clocked out' },
      { op: 'select', ids: [] },
    ],
    outputs: [{ kind: 'project', key: 'poster' }],
  });
  if (!job.ok) throw Error(job.error);
  await poster.open(job.outputs.poster);
  note.textContent = 'Try the cat, then undo in the poster.';
  button.disabled = false;
  button.onclick = async () => {
    try {
      button.disabled = true;
      const piece = source.selection();
      const w = Math.min(760, (piece.scene.frame.width * 830) / piece.scene.frame.height);
      const ids = await poster.insert(piece, {
        x: 450,
        y: 1100 - (piece.scene.frame.height * w) / piece.scene.frame.width / 2,
        width: w,
      });
      note.textContent =
        'Copied ' +
        ids.length +
        ' editable layer' +
        (ids.length === 1 ? '' : 's') +
        '. The source did not change.';
      if (document.documentElement.clientWidth <= 930)
        document.querySelector('#poster').scrollIntoView({ block: 'center' });
    } catch (e) {
      note.textContent = e.message;
    } finally {
      button.disabled = false;
    }
  };
} catch (e) {
  note.textContent = e.message;
}
