import assert from 'node:assert/strict';
import { attr, decodeEntities, elementById, elementsByClass, firstBoldText, firstImgSrc } from '../functions/_fiche.ts';

// Attribute names must match exactly, not as a suffix of data-* attributes.
assert.equal(attr('<img data-src="/wrong.png" src="/diagram.png">', 'src'), '/diagram.png');
assert.equal(attr('<div data-id="wrong" id="partImage">', 'id'), 'partImage');
assert.equal(attr("<a data-href='/wrong' href='/right'>", 'href'), '/right');
assert.equal(attr('<img src=/unquoted.png>', 'src'), '/unquoted.png');
assert.equal(attr('<img data-src="/wrong.png">', 'src'), '');

// Numeric entities (including the hexadecimal Thai names returned by PSS) become plain text.
assert.equal(decodeEntities('&#xE1D;&#xE32; / &#3613;&#3634;'), 'ฝา / ฝา');
assert.equal(attr('<input value="&#xE1D;&#xE32;">', 'value'), 'ฝา');
assert.equal(firstBoldText('<b>&#xE1D;&#xE32;</b>'), 'ฝา');
assert.equal(decodeEntities('&amp;#xE1D;'), '&#xE1D;'); // one pass; never recursively decode.
assert.equal(decodeEntities('&#0; &#x110000; &#xD800;'), '� � �');

// The Cloudflare parser must match the same arbitrary elements as Cheerio's .class selector.
const html = [
  '<a class="zoom-model card" data-pssproduct="P1" data-pssbrand="B1" data-pssmodel="M1"><b>Wave 125</b></a>',
  '<li class="partpic item" data-picpageno="12" data-picpageid="E01"><b>Engine</b><img data-src="/lazy.png" src="/thumb.png"></li>',
].join('');
const variants = elementsByClass(html, 'zoom-model');
assert.equal(variants.length, 1);
assert.equal(attr(variants[0].open, 'data-pssproduct'), 'P1');
assert.equal(firstBoldText(variants[0].inner), 'Wave 125');

const pages = elementsByClass(html, 'partpic');
assert.equal(pages.length, 1);
assert.equal(attr(pages[0].open, 'data-picpageno'), '12');
assert.equal(firstBoldText(pages[0].inner), 'Engine');
assert.equal(firstImgSrc(pages[0].inner), '/thumb.png');

// Class and ID matching use exact attributes, never data-class/data-id lookalikes.
assert.equal(elementsByClass('<div data-class="partpic">x</div>', 'partpic').length, 0);
assert.equal(elementsByClass('<div class="partpic-extra">x</div>', 'partpic').length, 0);
assert.equal(elementById('<div data-id="partImage"></div><img id="partImage" src="data:image/png;base64,AA">', 'partImage'), '<img id="partImage" src="data:image/png;base64,AA">');
assert.equal(elementById('<div data-id="partImage"></div>', 'partImage'), '');

// Explicit tag filtering remains supported for existing callers.
assert.equal(elementsByClass(html, 'partpic', 'div').length, 0);
assert.equal(elementsByClass('<div class="partpic">x</div>', 'partpic', 'div').length, 1);

console.log('✅ OEM fiche HTML parser tests passed');
