import {mkdir, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';

export async function buildMenu(project, output, hudMaterials = []) {
  const {scene, menu, slots} = project;
  if (!menu) throw new Error('Add a menu block to cod4-react.json before building.');
  const name = 'react_ui_' + scene;
  const menuFile = 'ui_mp/scriptmenus/' + name + '.menu';
  const script = 'hype/ui/' + name;
  const label = (rect, content, visibility = 'visible 1', scale = '.32') =>
    'itemDef { rect ' + rect + ' ' + content + ' textfont UI_FONT_NORMAL textscale ' + scale +
    ' textalign ITEM_ALIGN_MIDDLE_CENTER forecolor .92 .95 1 1 ' + visibility + ' decoration }';
  const panel = (rect, color) =>
    'itemDef { rect ' + rect + ' style WINDOW_STYLE_FILLED backcolor ' + color + ' visible 1 decoration }';
  const close = 'close self;';
  const items = [];
  const materials = new Set(hudMaterials);
  let y = 0;
  for (const {id, type, label: fallback, shader, width: imageWidth, height: imageHeight} of menu.items) {
    const width = type === 'image' ? (imageWidth ?? 288) : 288;
    const height = type === 'image' ? (imageHeight ?? 60) : 26;
    const rect = Math.floor((640 - width) / 2) + ' @Y' + y + '@ ' + width + ' ' + height + ' 0 0';
    if (type === 'image') {
      items.push('itemDef { rect ' + rect + ' style WINDOW_STYLE_SHADER background "' +
        shader + '" forecolor 1 1 1 1 visible 1 decoration }');
      materials.add(shader);
    } else {
      const slot = slots[id];
      const value = 'dvarString("rh_' + scene + '_' + slot + '")';
      if (type === 'button') {
        items.push('itemDef { name "' + id + '" rect ' + rect +
          ' type ITEM_TYPE_BUTTON style WINDOW_STYLE_FILLED backcolor .10 .14 .19 1 visible 1' +
          ' mouseEnter { setitemcolor "' + id + '" backcolor .19 .29 .39 1; }' +
          ' mouseExit { setitemcolor "' + id + '" backcolor .10 .14 .19 1; }' +
          ' action { scriptMenuResponse "rh_' + slot + '"; } }');
      }
      items.push(label(rect, 'text "' + fallback + '"', 'visible when(' + value + ' == "")'));
      items.push(label(rect, 'exp text(' + value + ')', 'visible when(' + value + ' != "")'));
    }
    y += height + 6;
  }
  if (y > 332) throw new Error('This menu is too tall. Remove some rows or images.');
  const top = Math.floor((480 - (y + 98)) / 2);
  const content = items.map(item => item.replace(/@Y(\d+)@/, (_, offset) => top + 54 + Number(offset)));
  const closeRect = '176 ' + (top + y + 58) + ' 288 24 0 0';
  const menuSource = [
    '#include "ui/menudef.h"', '', '{', '  menuDef {',
    '    name "' + name + '"', '    rect 0 0 640 480 0 0', '    popup', '    visible 0',
    '    onClose { scriptMenuResponse "rh_close"; }', '    onEsc { ' + close + ' }',
    ...[
      panel('160 ' + top + ' 320 ' + (y + 98) + ' 0 0', '.035 .053 .077 .96'),
      panel('160 ' + top + ' 320 3 0 0', '.24 .62 .9 1'),
      label('176 ' + (top + 10) + ' 288 34 0 0', 'text "' + menu.title + '"', 'visible 1', '.45'),
      ...content,
      'itemDef { rect ' + closeRect + ' type ITEM_TYPE_BUTTON visible 1 action { ' + close + ' } }',
      label(closeRect, 'text "Close"'),
    ].map(line => '    ' + line),
    '  }', '}', '',
  ].join('\n');
  const gsc = [
    'init()', '{', '    precacheMenu( "' + name + '" );', '}', '',
    'open()', '{',
    '    self notify( "' + name + '_replace" );',
    '    self thread waitForResponses();', '    self openMenu( "' + name + '" );', '}', '',
    'waitForResponses()', '{', '    self endon( "disconnect" );',
    '    self endon( "' + name + '_replace" );',
    '    for ( ;; )', '    {', '        self waittill( "menuresponse", menu, response );',
    '        if ( menu != "' + name + '" ) continue;',
    '        if ( response == "rh_close" ) return;', '        self uptownReactAction( response );',
    '    }', '}', '',
  ].join('\n');
  const lines = ['menufile,' + menuFile, 'rawfile,' + script + '.gsc',
    ...[...materials].map(material => 'material,' + material)];
  const files = [[menuFile, menuSource], [script + '.gsc', gsc], [name + '.csv', lines.join('\n') + '\n']];
  for (const [path, contents] of files) {
    const filename = join(output, path);
    await mkdir(dirname(filename), {recursive: true});
    await writeFile(filename, contents);
  }
  return {name, script: script.replaceAll('/', '\\'), files: files.map(([file]) => file)};
}
