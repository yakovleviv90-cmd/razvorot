import { path } from './geometry.mjs';

const glyphs = {
  А: '06 20 46;14 34', Б: '40 00 06 36 45 44 33 03', В: '06 00 30 41 42 33 03;33 44 45 36 06',
  Д: '06 05 45 46;15 20 40 45', Е: '40 00 06 46;03 33', И: '00 06 40 46', Й: '00 06 40 46;10 21 30',
  К: '00 06;40 03 46', Л: '06 15 20 40 46', Н: '00 06;40 46;03 43',
  О: '10 30 41 45 36 16 05 01 10', П: '06 00 40 46', Р: '06 00 30 42 33 03',
  С: '40 10 01 05 16 46', Т: '00 40;20 26', У: '00 23;40 16', Ш: '00 06 46 40;20 26',
  Ь: '00 06 36 45 44 33 03', Я: '46 40 10 01 02 13 43;03 06', Ц: '00 06 46 45;40 46', Ы: '00 06 26 35 34 23 03;40 46',
  м: '06 02 23 42 46',
  '0': '10 30 41 45 36 16 05 01 10', '1': '12 20 26;16 36', '2': '01 10 30 41 42 06 46',
  '3': '00 40 23 43 45 36 06', '4': '30 05 45;30 36', '5': '40 00 03 33 44 45 36 06',
  '6': '30 10 01 05 16 36 45 44 33 03', '7': '00 40 16', '8': '10 30 41 42 33 13 02 01 10;13 04 05 16 36 45 44 33',
  '9': '43 13 02 01 10 30 41 45 36 16', ',': '26 15', '×': '11 35;31 15',
};

export function strokeText(text, x, y, width, maxHeight, role = 'annotation') {
  const scale = Math.min(maxHeight / 6, width / (text.length * 6 - 2));
  const left = x + (width - (text.length * 6 - 2) * scale) / 2;
  const commands = [];
  for (const [i, symbol] of [...text].entries()) {
    for (const stroke of glyphs[symbol]?.split(';') ?? []) {
      for (const [j, point] of stroke.split(' ').entries()) {
        commands.push([j ? 'L' : 'M', left + (6 * i + Number(point[0])) * scale, y + Number(point[1]) * scale]);
      }
    }
  }
  return path(role, commands);
}

export function labelPanel(paths, title, x, y, w, h) {
  const fmt = number => String(+number.toFixed(2)).replace('.', ',');
  paths.push(strokeText(title, x, y - 9, w, 2.9));
  paths.push(strokeText(fmt(w) + ' × ' + fmt(h), x, y - 4.3, w, 2.5, 'dimension'));
}
