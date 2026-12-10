import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {dirname, extname, isAbsolute, join, relative, resolve} from 'node:path';
import {parse} from '@babel/parser';
import traverseModule from '@babel/traverse';
import {build} from 'esbuild';
import {typeCheckScene} from './type-check.js';

const traverse = traverseModule.default ?? traverseModule;
const imageExtensions = new Set(['.apng', '.gif', '.jpg', '.jpeg', '.png', '.tga', '.webp']);
const sourcePath = file => file.replaceAll('\\', '/');
const hash = value => createHash('sha256').update(value).digest('hex').slice(0, 12);

export function sceneBundle(entry, plugins) {
  return {entryPoints: [entry], bundle: true, write: false, metafile: true, format: 'esm',
    platform: 'node', packages: 'external', jsx: 'automatic', logLevel: 'silent', plugins};
}

function literal(attribute) {
  const node = attribute?.value?.type === 'JSXExpressionContainer' ? attribute.value.expression : attribute?.value;
  if (node?.type === 'StringLiteral' || node?.type === 'NumericLiteral') return node.value;
}

function imagesIn(source, file, loader, directory, scene) {
  if (!source.includes('@uptown/cod4-react') || !source.includes('src')) return [];
  const ast = parse(source, {sourceType: 'unambiguous', plugins: loader === 'tsx' ? ['jsx', 'typescript'] : ['jsx']});
  const images = [];
  const owner = sourcePath(relative(directory, file));
  traverse(ast, {
    JSXOpeningElement(path) {
      const name = path.node.name;
      const namespace = name.type === 'JSXMemberExpression' && name.object.type === 'JSXIdentifier' &&
        name.property.type === 'JSXIdentifier' && name.property.name === 'Image';
      const local = name.type === 'JSXIdentifier' ? name.name : namespace ? name.object.name : null;
      const binding = local && path.scope.getBinding(local)?.path;
      if (binding?.parentPath?.node.source?.value !== '@uptown/cod4-react' ||
          !(namespace ? binding.isImportNamespaceSpecifier() :
            binding.isImportSpecifier() && binding.node.imported.name === 'Image')) return;

      const attributes = new Map(path.node.attributes
        .filter(attribute => attribute.type === 'JSXAttribute' && attribute.name.type === 'JSXIdentifier')
        .map(attribute => [attribute.name.name, attribute]));
      const src = attributes.get('src');
      if (!src) return;
      const fail = message => { throw new Error(owner + ':' + src.loc.start.line + ' ' + message); };
      const value = literal(src);
      if (typeof value !== 'string' || isAbsolute(value) || !imageExtensions.has(extname(value).toLowerCase())) {
        fail('Image src needs a relative image path written as a string literal.');
      }
      if (attributes.has('shader')) fail('Use either src or shader on Image.');
      const surface = attributes.has('surface') ? literal(attributes.get('surface')) : 'hud';
      if (surface !== 'hud' && surface !== 'menu') fail('Image surface must be "hud" or "menu".');
      const fps = literal(attributes.get('fps'));
      if (attributes.has('fps') && (!Number.isInteger(fps) || fps < 1 || fps > 60)) {
        fail('Image fps must be a number from 1 to 60.');
      }
      const filePath = resolve(dirname(file), value);
      const material = 'rh_img_' + hash(JSON.stringify([scene, sourcePath(relative(directory, filePath)), fps]));
      const size = {};
      if (surface === 'menu') {
        for (const [property, max] of [['width', 288], ['height', 160]]) {
          if (!attributes.has(property)) continue;
          const dimension = literal(attributes.get(property));
          if (!Number.isInteger(dimension) || dimension < 16 || dimension > max) {
            fail('Menu image ' + property + ' must be an integer from 16 to ' + max + '.');
          }
          size[property] = dimension;
        }
      }
      images.push({file: filePath, owner, surface, fps, material, ...size,
        start: src.start, end: src.end, label: value});
    },
  });
  return images;
}

export function imageMetadata(json) {
  const {width, height} = JSON.parse(json);
  if (![width, height].every(value => Number.isInteger(value) && value > 0 && value <= 2048)) {
    throw new Error('Invalid generated image dimensions. Rebuild the UI assets.');
  }
  return {width, height};
}

export function imagePlugin({entry, directory = dirname(entry), scene, assetOutput, collect}) {
  return {
    name: 'cod4-image-sources',
    setup(builder) {
      builder.onLoad({filter: /\.(?:jsx?|tsx)$/, namespace: 'file'}, async ({path: file}) => {
        const source = await readFile(file, 'utf8');
        const loader = extname(file) === '.tsx' ? 'tsx' : 'jsx';
        const images = imagesIn(source, file, loader, directory, scene);
        if (collect) {
          collect.push(...images);
          return {contents: source, loader, resolveDir: dirname(file)};
        }

        let contents = source;
        const watchFiles = [];
        const errors = [];
        for (const image of images.sort((a, b) => b.start - a.start)) {
          let replacement = '';
          if (image.surface === 'hud') {
            const metadata = join(assetOutput, image.material + '.asset.json');
            watchFiles.push(metadata);
            try {
              const size = imageMetadata(await readFile(metadata, 'utf8'));
              const descriptor = {shader: image.material, ...size};
              replacement = 'src={' + JSON.stringify(descriptor) + '}';
            } catch (error) {
              const message = error.code === 'ENOENT' ?
                'Build the image ' + image.label + ' with cod4-react build-assets (or build-menu), then relink your mod.' :
                error.message;
              errors.push({text: message});
            }
          }
          contents = contents.slice(0, image.start) + replacement + contents.slice(image.end);
        }
        return {contents, loader, resolveDir: dirname(file), watchFiles, errors};
      });
    },
  };
}

export async function collectSceneImages(project) {
  const collect = [];
  try {
    const result = await build(sceneBundle(project.entry, [imagePlugin({...project, collect})]));
    await typeCheckScene(project)(result.metafile.inputs);
  } catch (error) {
    throw new Error(error.errors?.map(item => item.text).join('\n') || error.message);
  }
  return collect.sort((a, b) => a.owner.localeCompare(b.owner) || a.start - b.start);
}
