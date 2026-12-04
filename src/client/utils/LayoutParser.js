import splitters, {getDefaultSplitter} from '../splitters';
import xmlParser from 'xml2js';
import plist from 'plist';

function extractJsonMeta(content) {
    let json = JSON.parse(content);
    let meta = json.meta || {};

    let size = null;
    if (meta.size && meta.size.w !== undefined && meta.size.h !== undefined) {
        size = { w: meta.size.w * 1, h: meta.size.h * 1 };
    }

    let scale = null;
    if (meta.scale !== undefined && meta.scale !== null) {
        scale = meta.scale * 1;
        if (isNaN(scale) || scale <= 0) scale = null;
    }

    return { size, image: meta.image || null, scale };
}

function extractXmlMeta(content, cb) {
    xmlParser.parseString(content, (err, atlas) => {
        if (err || !atlas || !atlas.TextureAtlas) {
            cb(null);
            return;
        }

        let root = atlas.TextureAtlas.$ || {};
        let w = root.width * 1;
        let h = root.height * 1;

        let scale = null;
        if (root.scale !== undefined && root.scale !== null) {
            scale = root.scale * 1;
            if (isNaN(scale) || scale <= 0) scale = null;
        }

        cb({
            size: (w && h) ? { w, h } : null,
            image: root.imagePath || root.image || null,
            scale
        });
    });
}

function extractPlistMeta(content) {
    let atlas = plist.parse(content);
    let meta = atlas.metadata || atlas.meta || {};

    let size = null;
    if (typeof meta.size === "string") {
        let m = meta.size.match(/\{?\s*(\d+)\s*,\s*(\d+)\s*\}?/);
        if (m) size = { w: m[1] * 1, h: m[2] * 1 };
    }
    else if (meta.size && meta.size.w !== undefined && meta.size.h !== undefined) {
        size = { w: meta.size.w * 1, h: meta.size.h * 1 };
    }
    else if (meta.width !== undefined && meta.height !== undefined) {
        size = { w: meta.width * 1, h: meta.height * 1 };
    }

    return {
        size,
        image: meta.textureFileName || meta.realTextureFileName || meta.image || null,
        scale: null
    };
}

function extractSpineMeta(content) {
    let lines = content.split(/\r?\n/);

    let image = (lines[1] || "").trim() || null;
    let size = null;
    let sizeLine = (lines[2] || "").trim();

    if (sizeLine.indexOf("size:") === 0) {
        let parts = sizeLine.substring(5).split(",");
        if (parts.length === 2) {
            let w = parseInt(parts[0]);
            let h = parseInt(parts[1]);
            if (!isNaN(w) && !isNaN(h)) size = { w, h };
        }
    }

    return { size, image, scale: null };
}

function extractLayoutMeta(splitterType, content, cb) {
    try {
        if (splitterType === "JSON (array)" || splitterType === "JSON (hash)") {
            cb(extractJsonMeta(content));
            return;
        }
        if (splitterType === "XML") {
            extractXmlMeta(content, cb);
            return;
        }
        if (splitterType === "UIKit") {
            cb(extractPlistMeta(content));
            return;
        }
        if (splitterType === "Spine") {
            cb(extractSpineMeta(content));
            return;
        }
    }
    catch (e) {
    }

    cb(null);
}

// Detects which atlas/layout format the supplied data belongs to and returns
// the parsed sprite layout entries. The result is `{splitter, frames, meta}` on
// success or `null` when no supported format matches.
function parseLayoutData(content, cb) {
    let pending = 0;
    let settled = false;

    const finish = (result) => {
        if (settled) return;
        settled = true;
        cb(result);
    };

    const candidates = splitters.filter(splitter => splitter.type !== getDefaultSplitter().type);

    for (let splitter of candidates) {
        pending++;

        let called = false;
        splitter.check(content, (checked) => {
            if (called) return;
            called = true;
            pending--;

            if (settled) return;

            if (checked) {
                splitter.split(content, {}, (frames) => {
                    if (!frames || !frames.length) {
                        finish(null);
                        return;
                    }

                    extractLayoutMeta(splitter.type, content, (meta) => {
                        finish({ splitter, frames, meta: meta || { size: null, image: null, scale: null } });
                    });
                });
            }
            else if (pending === 0) {
                finish(null);
            }
        });
    }

    if (pending === 0) {
        finish(null);
    }
}

export { parseLayoutData };
