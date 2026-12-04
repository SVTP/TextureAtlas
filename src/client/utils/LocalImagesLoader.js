import { tgaToPngDataUrl } from './TgaDecoder';

class LocalImagesLoader {

    constructor() {
        this.data = null;
        this.loaded = {};
        this.loadedCnt = 0;

        this.onProgress = null;
        this.onEnd = null;

        this.waitImages = this.waitImages.bind(this);
    }

    load(data, onProgress = null, onEnd = null) {
        this.data = [];

        for (let i = 0; i < data.length; i++) {
            this.data.push(data[i]);
        }

        this.onProgress = onProgress;
        this.onEnd = onEnd;

        this.loadNext();
    }

    loadNext() {
        if (!this.data.length) {
            this.waitImages();
            return;
        }

        let types = ["image/png", "image/jpg", "image/jpeg", "image/gif"];
        let item = this.data.shift();

        let path = "";
        let name = "";

        if (item.path) {
            path = item.path.split("\\").join("/");
            name = path.split("/").pop();
        }
        else {
            path = item.name;
            name = item.name;
        }

        if (types.indexOf(item.type) >= 0) {
            let img = new Image();

            img.fsPath = {
                name: name,
                path: path,
                folder: ""
            };

            let reader = new FileReader();
            reader.onload = e => {
                img.src = e.target.result;
                img._base64 = e.target.result;

                this.loaded[item.name] = img;
                this.loadedCnt++;

                if (this.onProgress) {
                    this.onProgress(this.loadedCnt / (this.loadedCnt + this.data.length));
                }

                this.loadNext();
            };

            reader.readAsDataURL(item);
        }
        else if (name.split(".").pop().toLowerCase() === "tga") {
            let img = new Image();

            img.fsPath = {
                name: name,
                path: path,
                folder: ""
            };

            let reader = new FileReader();
            reader.onload = e => {
                try {
                    let src = tgaToPngDataUrl(e.target.result);

                    img.src = src;
                    img._base64 = src;

                    this.loaded[item.name] = img;
                    this.loadedCnt++;

                    if (this.onProgress) {
                        this.onProgress(this.loadedCnt / (this.loadedCnt + this.data.length));
                    }

                    this.loadNext();
                }
                catch (err) {
                    console.warn("Cannot decode " + name + ": " + err.message);
                    this.loadNext();
                }
            };

            reader.readAsArrayBuffer(item);
        }
        else {
            this.loadNext();
        }
    }

    waitImages() {
        let ready = true;

        for (let key of Object.keys(this.loaded)) {
            if (!this.loaded[key].complete) {
                ready = false;
                break;
            }
        }

        if (ready) {
            if (this.onEnd) this.onEnd(this.loaded);
        }
        else {
            setTimeout(this.waitImages, 50);
        }
    }
}

export default LocalImagesLoader;
