import path from 'node:path';
import { constants } from 'node:zlib';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { PNG } from 'pngjs';
import { SRC_DIR } from './webpack.constants.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const PNG_DATA_URL = 'data:image/png;base64,';

function compressPng(content) {
  const image = PNG.sync.read(content);
  const compressed = PNG.sync.write(image, {
    colorType: image.colorType,
    deflateStrategy: constants.Z_DEFAULT_STRATEGY,
  });
  return compressed.length < content.length ? compressed : content;
}

/** Сжимает статические PNG, включая растровые изображения внутри двух SVG. */
export function optimizeImage(content, filename) {
  const relativePath = path.relative(SRC_DIR, filename).split(path.sep).join('/');
  if (relativePath === 'assets/profile/avatar.png') {
    return compressPng(content);
  }
  if (relativePath !== 'assets/profile/img-author.svg' && relativePath !== 'assets/favicon.svg') {
    return content;
  }

  const svg = new DOMParser().parseFromString(content.toString('utf8'), 'image/svg+xml');
  const image = svg.getElementsByTagNameNS(SVG_NS, 'image').item(0);
  const href = image?.getAttributeNode('href') ?? image?.getAttributeNodeNS(XLINK_NS, 'href');
  if (!href?.value.startsWith(PNG_DATA_URL)) {
    return content;
  }

  const png = Buffer.from(href.value.slice(PNG_DATA_URL.length), 'base64');
  const compressed = compressPng(png);
  if (compressed === png) {
    return content;
  }

  href.value = PNG_DATA_URL + compressed.toString('base64');
  const result = Buffer.from(new XMLSerializer().serializeToString(svg));
  return result.length < content.length ? result : content;
}
