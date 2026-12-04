// Decoder for uncompressed and RLE-compressed Truevision TGA images.
// Supports true-color (15/16/24/32 bpp), grayscale (8 bpp) and
// color-mapped (8 bpp indexed) images, and produces RGBA pixel data
// that can be drawn onto a canvas.

function toUint8Array(input) {
    if (input instanceof Uint8Array) {
        return input;
    }
    if (input instanceof ArrayBuffer) {
        return new Uint8Array(input);
    }
    if (ArrayBuffer.isView(input)) {
        return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    }
    throw new Error("Unsupported TGA input");
}

function readPalette(buf, offset, count, depth) {
    const palette = new Array(count);
    const bytesPerEntry = Math.ceil(depth / 8);

    for (let i = 0; i < count; i++) {
        let r, g, b, a;

        if (depth === 15 || depth === 16) {
            const v = buf[offset] | (buf[offset + 1] << 8);
            r = ((v >> 10) & 0x1f) * 255 / 31;
            g = ((v >> 5) & 0x1f) * 255 / 31;
            b = (v & 0x1f) * 255 / 31;
            a = depth === 16 ? ((v >> 15) & 0x1) * 255 : 255;
        }
        else {
            b = buf[offset];
            g = buf[offset + 1];
            r = buf[offset + 2];
            a = depth === 32 ? buf[offset + 3] : 255;
        }

        palette[i] = [Math.round(r), Math.round(g), Math.round(b), a];
        offset += bytesPerEntry;
    }

    return palette;
}

function flipVertical(data, width, height) {
    const rowSize = width * 4;
    const tmp = new Uint8ClampedArray(rowSize);

    for (let y = 0; y < Math.floor(height / 2); y++) {
        const top = y * rowSize;
        const bottom = (height - 1 - y) * rowSize;

        tmp.set(data.subarray(top, top + rowSize));
        data.copyWithin(top, bottom, bottom + rowSize);
        data.set(tmp, bottom);
    }
}

function flipHorizontal(data, width, height) {
    const tmp = new Uint8ClampedArray(4);

    for (let y = 0; y < height; y++) {
        const row = y * width * 4;
        for (let x = 0; x < Math.floor(width / 2); x++) {
            const a = row + x * 4;
            const b = row + (width - 1 - x) * 4;

            tmp.set(data.subarray(a, a + 4));
            data.copyWithin(a, b, b + 4);
            data.set(tmp, b);
        }
    }
}

export function decodeTga(input) {
    const buf = toUint8Array(input);

    if (buf.length < 18) {
        throw new Error("Invalid TGA: header is too short");
    }

    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const idLength = buf[0];
    const colorMapType = buf[1];
    const imageType = buf[2];
    const colorMapLength = view.getUint16(5, true);
    const colorMapDepth = buf[7];
    const width = view.getUint16(12, true);
    const height = view.getUint16(14, true);
    const pixelDepth = buf[16];
    const descriptor = buf[17];

    if (!width || !height) {
        throw new Error("Invalid TGA: zero image size");
    }

    const isColorMapped = imageType === 1 || imageType === 9;
    const isGrayscale = imageType === 3 || imageType === 11;
    const isTrueColor = imageType === 2 || imageType === 10;
    const isRle = imageType === 9 || imageType === 10 || imageType === 11;

    if (!isColorMapped && !isGrayscale && !isTrueColor) {
        throw new Error("Unsupported TGA image type: " + imageType);
    }

    let offset = 18 + idLength;
    let palette = null;

    if (colorMapType === 1) {
        const paletteBytes = colorMapLength * Math.ceil(colorMapDepth / 8);
        palette = readPalette(buf, offset, colorMapLength, colorMapDepth);
        offset += paletteBytes;
    }

    if (isColorMapped && !palette) {
        throw new Error("Invalid TGA: missing color map");
    }

    const pixelCount = width * height;
    const data = new Uint8ClampedArray(pixelCount * 4);

    const readPixel = () => {
        if (offset >= buf.length) {
            throw new Error("Invalid TGA: unexpected end of data");
        }

        if (isColorMapped) {
            let index;
            if (pixelDepth === 16) {
                index = buf[offset] | (buf[offset + 1] << 8);
                offset += 2;
            }
            else {
                index = buf[offset++];
            }

            return palette[index] || [0, 0, 0, 255];
        }

        if (isGrayscale) {
            const gray = buf[offset++];
            if (pixelDepth === 16) {
                const alpha = buf[offset++];
                return [gray, gray, gray, alpha];
            }
            return [gray, gray, gray, 255];
        }

        if (pixelDepth === 15 || pixelDepth === 16) {
            const v = buf[offset] | (buf[offset + 1] << 8);
            offset += 2;

            return [
                Math.round(((v >> 10) & 0x1f) * 255 / 31),
                Math.round(((v >> 5) & 0x1f) * 255 / 31),
                Math.round((v & 0x1f) * 255 / 31),
                pixelDepth === 16 ? ((v >> 15) & 0x1) * 255 : 255
            ];
        }

        const b = buf[offset++];
        const g = buf[offset++];
        const r = buf[offset++];
        const a = pixelDepth === 32 ? buf[offset++] : 255;

        return [r, g, b, a];
    };

    let px = 0;

    if (!isRle) {
        for (let i = 0; i < pixelCount; i++) {
            const c = readPixel();
            data.set(c, px * 4);
            px++;
        }
    }
    else {
        while (px < pixelCount) {
            const packet = buf[offset++];
            const count = (packet & 0x7f) + 1;

            if (packet & 0x80) {
                const c = readPixel();
                for (let i = 0; i < count && px < pixelCount; i++) {
                    data.set(c, px * 4);
                    px++;
                }
            }
            else {
                for (let i = 0; i < count && px < pixelCount; i++) {
                    const c = readPixel();
                    data.set(c, px * 4);
                    px++;
                }
            }
        }
    }

    // TGA stores rows bottom-to-top by default.
    if (!(descriptor & 0x20)) {
        flipVertical(data, width, height);
    }
    if (descriptor & 0x10) {
        flipHorizontal(data, width, height);
    }

    return { width, height, data };
}

export function tgaToPngDataUrl(input) {
    const { width, height, data } = decodeTga(input);

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    const imageData = ctx.createImageData(width, height);
    imageData.data.set(data);
    ctx.putImageData(imageData, 0, 0);

    return canvas.toDataURL("image/png");
}
