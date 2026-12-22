// Render the maintained vector master into a conventional Apple icon catalog.
const fs = require('node:fs'),
  path = require('node:path'),
  { execFileSync } = require('node:child_process');
const base = path.join(__dirname, '..', 'apple');
const folder = path.join(base, 'App', 'Assets.xcassets', 'AppIcon.appiconset');
fs.mkdirSync(folder, { recursive: true });
const source = fs.readFileSync(path.join(base, 'Icon.svg'), 'utf8');
const mac = source
  .replace(
    '<rect width="1024" height="1024" fill="url(#paper)"/>',
    '<rect x="101" y="117" width="822" height="822" rx="191" fill="#05070a" opacity=".18"/>' +
      '<rect x="101" y="106" width="822" height="822" rx="191" fill="#9ebd3c"/>' +
      '<rect x="101" y="101" width="822" height="822" rx="191" fill="url(#paper)" stroke="#dfef80" stroke-width="3"/>'
  )
  .replace('scale(16.4)', 'scale(13.8)');
function raster(svg, filename, width) {
  const file = path.join(folder, filename);
  execFileSync('rsvg-convert', ['-w', width + '', '-h', width + '', '-o', file], { input: svg });
}
const images = [{ size: '1024x1024', filename: 'Phone.png', platform: 'ios', idiom: 'universal' }];
raster(source, 'Phone.png', 1024);
for (const size of [16, 32, 128, 256, 512])
  for (const factor of [1, 2]) {
    const filename = 'Mac-' + size + '@' + factor + 'x.png';
    images.push({ size: size + 'x' + size, idiom: 'mac', scale: factor + 'x', filename });
    raster(mac, filename, size * factor);
  }
const info = { author: 'Peelroom', version: 1 };
fs.writeFileSync(path.join(folder, 'Contents.json'), JSON.stringify({ images, info }, null, 2) + '\n');
fs.writeFileSync(path.join(folder, '..', 'Contents.json'), JSON.stringify({ info }, null, 2) + '\n');
