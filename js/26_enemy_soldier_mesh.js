/**
 * ============================================================================
 * 26_enemy_soldier_mesh.js
 * 敵軍特勤士兵高密度寫實雕刻、布料褶皺、不對稱戰術裝備與同款 M4A1 URGI
 * ============================================================================
 */
(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('26_enemy_soldier_mesh.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    const SOLDIER_SPECS = Object.freeze({
        radius: 0.44,
        totalHeight: 1.84,
        headCenterY: 1.58,
        headRadius: 0.18,
        torsoCenterY: 1.13,
        torsoHalfHeight: 0.35,
        palette: Object.freeze({
            armorBase: 0x4f563b,
            armorOlive: 0x5c6444,
            armorTan: 0x7c6948,
            uniformCharcoal: 0x262421,
            uniformSlate: 0x312e2a,
            balaclava: 0x191715,
            helmetOlive: 0x3e4431,
            helmetTan: 0x6e5d41,
            nvgHousing: 0x2e2b26,
            nvgOptic: 0x24594c,
            goggleFrame: 0x211e1b,
            goggleAmber: 0xc68824,
            goggleSmoke: 0x3a352f,
            pouchDark: 0x2e2922,
            pouchTan: 0x69573b,
            gloveDark: 0x22201d,
            gloveArmor: 0x5f5038,
            m4Receiver: 0x22252a,
            m4SandRail: 0xb58f57,
            m4Barrel: 0x343942,
            m4Mag: 0x181a1e,
            hitFlash: 0xff9e7d
        })
    });

    function clampNum(v, lo, hi) {
        if (typeof v !== 'number' || Number.isNaN(v)) return lo;
        if (v < lo) return lo;
        if (v > hi) return hi;
        return v;
    }

    function lerpNum(a, b, t) {
        return a + (b - a) * t;
    }

    function smoothstepNum(e0, e1, x) {
        const t = clampNum((x - e0) / Math.max(1e-5, e1 - e0), 0, 1);
        return t * t * (3 - 2 * t);
    }

    function hash2D(x, y, seed) {
        let n = Math.imul(Math.floor(x * 1000) | 0, 374761393)
            + Math.imul(Math.floor(y * 1000) | 0, 668265263)
            + Math.imul(seed | 0, 1442695041);
        n = (n ^ (n >>> 13)) >>> 0;
        n = Math.imul(n, 1274126177) >>> 0;
        return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    }

    function valueNoise2D(x, y, seed) {
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        const xf = x - xi;
        const yf = y - yi;
        const u = xf * xf * (3 - 2 * xf);
        const v = yf * yf * (3 - 2 * yf);

        const a = hash2D(xi, yi, seed);
        const b = hash2D(xi + 1, yi, seed);
        const c = hash2D(xi, yi + 1, seed);
        const d = hash2D(xi + 1, yi + 1, seed);

        return lerpNum(lerpNum(a, b, u), lerpNum(c, d, u), v);
    }

    function fbm2D(x, y, seed, octaves) {
        let sum = 0;
        let amp = 0.5;
        let freq = 1.0;
        let norm = 0;
        const oct = octaves || 4;
        for (let i = 0; i < oct; i++) {
            sum += amp * valueNoise2D(x * freq, y * freq, seed + i * 97);
            norm += amp;
            amp *= 0.5;
            freq *= 2.03;
        }
        return sum / Math.max(1e-5, norm);
    }

    function buildClothPBRTextures(ThreeMod, texBucket, opts) {
        if (!ThreeMod || typeof document === 'undefined') {
            return { map: null, normalMap: null, bumpMap: null, roughnessMap: null };
        }
        const cfg = opts || {};
        const size = 256;
        const seed = (cfg.seed || 7301) >>> 0;

        const cCanvas = document.createElement('canvas');
        cCanvas.width = size;
        cCanvas.height = size;
        const cCtx = cCanvas.getContext('2d');

        const nCanvas = document.createElement('canvas');
        nCanvas.width = size;
        nCanvas.height = size;
        const nCtx = nCanvas.getContext('2d');

        const rCanvas = document.createElement('canvas');
        rCanvas.width = size;
        rCanvas.height = size;
        const rCtx = rCanvas.getContext('2d');

        if (!cCtx || !nCtx || !rCtx) {
            return { map: null, normalMap: null, bumpMap: null, roughnessMap: null };
        }

        const colors = cfg.colors || [
            [42, 39, 35],
            [58, 54, 48],
            [76, 72, 56],
            [34, 32, 29]
        ];

        const cImg = cCtx.createImageData(size, size);
        const rImg = rCtx.createImageData(size, size);
        const heightGrid = new Float32Array(size * size);

        for (let y = 0; y < size; y++) {
            const ny = y / size;
            for (let x = 0; x < size; x++) {
                const nx = x / size;
                const idx = y * size + x;

                const patchN = fbm2D(nx * 6.5, ny * 6.5, seed, 3);
                const cIdx = Math.min(colors.length - 1, Math.floor(patchN * colors.length));
                const base = colors[cIdx];

                // 織物斜紋與布料拉扯皺褶
                const weave = ((x + y) % 4 === 0 ? 0.08 : 0) + ((x - y + size * 2) % 4 === 0 ? -0.05 : 0);
                const wrinkleA = Math.sin(nx * Math.PI * 10.0 + fbm2D(nx * 4, ny * 4, seed + 19, 3) * 4.5);
                const wrinkleB = Math.cos(ny * Math.PI * 14.0 - nx * Math.PI * 4.0 + fbm2D(nx * 7, ny * 7, seed + 41, 3) * 3.2);
                const microGrain = (hash2D(x, y, seed + 83) - 0.5) * 0.14;

                const foldHeight = clampNum(
                    0.5 + wrinkleA * 0.22 + wrinkleB * 0.15 + weave + microGrain,
                    0,
                    1
                );
                heightGrid[idx] = foldHeight;

                const shade = (foldHeight - 0.5) * 34;
                const r = clampNum(base[0] + shade, 14, 215);
                const g = clampNum(base[1] + shade * 0.96, 14, 210);
                const b = clampNum(base[2] + shade * 0.90, 12, 195);

                const o = idx * 4;
                cImg.data[o] = r;
                cImg.data[o + 1] = g;
                cImg.data[o + 2] = b;
                cImg.data[o + 3] = 255;

                const roughBase = typeof cfg.roughnessCenter === 'number' ? cfg.roughnessCenter : 0.78;
                const roughVal = clampNum((roughBase - (foldHeight - 0.5) * 0.24) * 255, 48, 248);
                rImg.data[o] = roughVal;
                rImg.data[o + 1] = roughVal;
                rImg.data[o + 2] = roughVal;
                rImg.data[o + 3] = 255;
            }
        }

        const nImg = nCtx.createImageData(size, size);
        const strength = typeof cfg.normalStrength === 'number' ? cfg.normalStrength : 4.2;
        for (let y = 0; y < size; y++) {
            const yPrev = (y - 1 + size) % size;
            const yNext = (y + 1) % size;
            for (let x = 0; x < size; x++) {
                const xPrev = (x - 1 + size) % size;
                const xNext = (x + 1) % size;

                const hL = heightGrid[y * size + xPrev];
                const hR = heightGrid[y * size + xNext];
                const hU = heightGrid[yPrev * size + x];
                const hD = heightGrid[yNext * size + x];

                let nx = -(hR - hL) * strength;
                let ny = -(hD - hU) * strength;
                let nz = 1.0;
                const invLen = 1.0 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0);
                nx *= invLen;
                ny *= invLen;
                nz *= invLen;

                const o = (y * size + x) * 4;
                nImg.data[o] = clampNum((nx * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 1] = clampNum((ny * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 2] = clampNum((nz * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 3] = 255;
            }
        }

        cCtx.putImageData(cImg, 0, 0);
        nCtx.putImageData(nImg, 0, 0);
        rCtx.putImageData(rImg, 0, 0);

        const mapTex = new ThreeMod.CanvasTexture(cCanvas);
        const normTex = new ThreeMod.CanvasTexture(nCanvas);
        const roughTex = new ThreeMod.CanvasTexture(rCanvas);

        if (ThreeMod.SRGBColorSpace) {
            mapTex.colorSpace = ThreeMod.SRGBColorSpace;
        }
        const repX = cfg.repeatX || 2;
        const repY = cfg.repeatY || 2;
        mapTex.wrapS = mapTex.wrapT = ThreeMod.RepeatWrapping;
        normTex.wrapS = normTex.wrapT = ThreeMod.RepeatWrapping;
        roughTex.wrapS = roughTex.wrapT = ThreeMod.RepeatWrapping;
        mapTex.repeat.set(repX, repY);
        normTex.repeat.set(repX, repY);
        roughTex.repeat.set(repX, repY);

        texBucket.push(mapTex, normTex, roughTex);
        return {
            map: mapTex,
            normalMap: normTex,
            bumpMap: roughTex,
            roughnessMap: roughTex
        };
    }

    function createEnemyMaterialsBundle(ThreeMod, matBucket, texBucket) {
        const p = SOLDIER_SPECS.palette;

        const uniformTex = buildClothPBRTextures(ThreeMod, texBucket, {
            seed: 7301,
            colors: [
                [38, 35, 32],
                [52, 48, 43],
                [66, 61, 52],
                [30, 28, 25]
            ],
            roughnessCenter: 0.84,
            normalStrength: 4.5,
            repeatX: 2,
            repeatY: 3
        });

        const vestTex = buildClothPBRTextures(ThreeMod, texBucket, {
            seed: 8419,
            colors: [
                [76, 82, 56],
                [98, 92, 66],
                [62, 68, 46],
                [112, 96, 68]
            ],
            roughnessCenter: 0.68,
            normalStrength: 4.0,
            repeatX: 2,
            repeatY: 2
        });

        const uniformMat = new ThreeMod.MeshStandardMaterial({
            map: uniformTex.map,
            normalMap: uniformTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.55, 1.55),
            bumpMap: uniformTex.bumpMap,
            bumpScale: 0.0045,
            roughnessMap: uniformTex.roughnessMap,
            color: p.uniformCharcoal,
            roughness: 0.85,
            metalness: 0.06,
            side: ThreeMod.DoubleSide
        });

        const sleeveMat = new ThreeMod.MeshStandardMaterial({
            map: uniformTex.map,
            normalMap: uniformTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.6, 1.6),
            bumpMap: uniformTex.bumpMap,
            bumpScale: 0.0048,
            roughnessMap: uniformTex.roughnessMap,
            color: p.uniformSlate,
            roughness: 0.82,
            metalness: 0.08,
            side: ThreeMod.DoubleSide
        });

        const balaclavaMat = new ThreeMod.MeshStandardMaterial({
            map: uniformTex.map,
            normalMap: uniformTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.4, 1.4),
            color: p.balaclava,
            roughness: 0.9,
            metalness: 0.04,
            side: ThreeMod.DoubleSide
        });

        const armorOliveMat = new ThreeMod.MeshStandardMaterial({
            map: vestTex.map,
            normalMap: vestTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.45, 1.45),
            roughnessMap: vestTex.roughnessMap,
            color: p.armorOlive,
            roughness: 0.66,
            metalness: 0.22,
            side: ThreeMod.DoubleSide
        });

        const armorTanMat = new ThreeMod.MeshStandardMaterial({
            map: vestTex.map,
            normalMap: vestTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.3, 1.3),
            roughnessMap: vestTex.roughnessMap,
            color: p.armorTan,
            roughness: 0.56,
            metalness: 0.32,
            side: ThreeMod.DoubleSide
        });

        const helmetMat = new ThreeMod.MeshStandardMaterial({
            map: vestTex.map,
            normalMap: vestTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.3, 1.3),
            color: p.helmetOlive,
            roughness: 0.5,
            metalness: 0.42,
            side: ThreeMod.DoubleSide
        });

        const helmetTanMat = new ThreeMod.MeshStandardMaterial({
            map: vestTex.map,
            color: p.helmetTan,
            roughness: 0.52,
            metalness: 0.36
        });

        const nvgHousingMat = new ThreeMod.MeshStandardMaterial({
            color: p.nvgHousing,
            roughness: 0.36,
            metalness: 0.78
        });

        const nvgOpticMat = new ThreeMod.MeshPhysicalMaterial({
            color: p.nvgOptic,
            emissive: 0x0b261f,
            emissiveIntensity: 0.4,
            roughness: 0.1,
            metalness: 0.88,
            clearcoat: 0.92
        });

        const goggleFrameMat = new ThreeMod.MeshStandardMaterial({
            color: p.goggleFrame,
            roughness: 0.54,
            metalness: 0.28
        });

        const goggleAmberMat = new ThreeMod.MeshPhysicalMaterial({
            color: p.goggleAmber,
            roughness: 0.14,
            metalness: 0.74,
            clearcoat: 0.88,
            clearcoatRoughness: 0.08
        });

        const pouchDarkMat = new ThreeMod.MeshStandardMaterial({
            map: vestTex.map,
            normalMap: vestTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.35, 1.35),
            color: p.pouchDark,
            roughness: 0.74,
            metalness: 0.16,
            side: ThreeMod.DoubleSide
        });

        const pouchTanMat = new ThreeMod.MeshStandardMaterial({
            map: vestTex.map,
            color: p.pouchTan,
            roughness: 0.68,
            metalness: 0.22,
            side: ThreeMod.DoubleSide
        });

        const gloveDarkMat = new ThreeMod.MeshStandardMaterial({
            map: uniformTex.map,
            color: p.gloveDark,
            roughness: 0.72,
            metalness: 0.14
        });

        const gloveArmorMat = new ThreeMod.MeshStandardMaterial({
            map: vestTex.map,
            color: p.gloveArmor,
            roughness: 0.54,
            metalness: 0.28
        });

        const m4ReceiverMat = new ThreeMod.MeshStandardMaterial({
            color: p.m4Receiver,
            roughness: 0.32,
            metalness: 0.88
        });

        const m4SandRailMat = new ThreeMod.MeshStandardMaterial({
            map: vestTex.map,
            color: p.m4SandRail,
            roughness: 0.4,
            metalness: 0.65
        });

        const m4BarrelMat = new ThreeMod.MeshStandardMaterial({
            color: p.m4Barrel,
            roughness: 0.24,
            metalness: 0.92
        });

        const m4MagMat = new ThreeMod.MeshStandardMaterial({
            color: p.m4Mag,
            roughness: 0.42,
            metalness: 0.58
        });

        const hitFlashMat = new ThreeMod.MeshBasicMaterial({ color: p.hitFlash });

        matBucket.push(
            uniformMat,
            sleeveMat,
            balaclavaMat,
            armorOliveMat,
            armorTanMat,
            helmetMat,
            helmetTanMat,
            nvgHousingMat,
            nvgOpticMat,
            goggleFrameMat,
            goggleAmberMat,
            pouchDarkMat,
            pouchTanMat,
            gloveDarkMat,
            gloveArmorMat,
            m4ReceiverMat,
            m4SandRailMat,
            m4BarrelMat,
            m4MagMat,
            hitFlashMat
        );

        return {
            uniform: uniformMat,
            sleeve: sleeveMat,
            balaclava: balaclavaMat,
            armorOlive: armorOliveMat,
            armorTan: armorTanMat,
            helmet: helmetMat,
            helmetTan: helmetTanMat,
            nvgHousing: nvgHousingMat,
            nvgOptic: nvgOpticMat,
            goggleFrame: goggleFrameMat,
            goggleAmber: goggleAmberMat,
            pouchDark: pouchDarkMat,
            pouchTan: pouchTanMat,
            gloveDark: gloveDarkMat,
            gloveArmor: gloveArmorMat,
            m4Receiver: m4ReceiverMat,
            m4SandRail: m4SandRailMat,
            m4Barrel: m4BarrelMat,
            m4Mag: m4MagMat,
            hitFlash: hitFlashMat
        };
    }

    // 雕刻高密度寫實布料褶皺軀幹（胸腹肌理、腰帶上方折疊皺褶與不對稱布料起伏）
    function createWrinkledTorsoGeo(ThreeMod, geoBucket) {
        const nu = 44;
        const nv = 48;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const yPos = (t - 0.5) * 0.64;

            const waistPinch = 1.0 - 0.11 * Math.exp(-Math.pow((t - 0.32) / 0.15, 2));
            const chestExpand = 1.0 + 0.19 * Math.exp(-Math.pow((t - 0.72) / 0.18, 2));
            const shoulderTaper = t > 0.84 ? lerpNum(1.0, 0.56, (t - 0.84) / 0.16) : 1.0;

            const rxBase = 0.202 * waistPinch * chestExpand * shoulderTaper;
            const rzBase = 0.148 * waistPinch * (1.0 + 0.15 * Math.sin(t * Math.PI)) * shoulderTaper;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);

                const pecSculpt = (sinT < -0.18 && t > 0.52 && t < 0.86)
                    ? 0.013 * Math.cos(cosT * 1.55) * Math.sin(((t - 0.52) / 0.34) * Math.PI)
                    : 0;

                // 腰部與肋側斜向布料褶皺 + 不對稱微起伏
                const waistCrease = Math.exp(-Math.pow((t - 0.26) / 0.14, 2))
                    * (0.008 * Math.sin(th * 6.0 + t * 22.0) + 0.005 * Math.cos(th * 9.0 - t * 14.0));
                const sideFold = Math.abs(cosT) * (0.005 * Math.sin(t * 34.0 + th * 3.0));
                const asymNoise = (fbm2D(cosT * 2.4 + 2.0, t * 5.2, 1103, 3) - 0.5) * 0.009;

                const radialDelta = pecSculpt + waistCrease + sideFold + asymNoise;
                const vIdx = i * nv + j;
                positions[vIdx * 3] = (rxBase + radialDelta) * cosT;
                positions[vIdx * 3 + 1] = yPos;
                positions[vIdx * 3 + 2] = (rzBase + radialDelta) * sinT;

                uvs[vIdx * 2] = 0.5 + 0.45 * cosT;
                uvs[vIdx * 2 + 1] = t;
            }
        }

        for (let i = 0; i < nu - 1; i++) {
            for (let j = 0; j < nv; j++) {
                const jn = (j + 1) % nv;
                const a = i * nv + j;
                const b = (i + 1) * nv + j;
                const c = (i + 1) * nv + jn;
                const d = i * nv + jn;
                indices.push(a, d, b, b, d, c);
            }
        }

        const geo = new ThreeMod.BufferGeometry();
        geo.setAttribute('position', new ThreeMod.BufferAttribute(positions, 3));
        geo.setAttribute('uv', new ThreeMod.BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    // 雕刻高密度布料褶皺肢體（手臂與腿部自然垂褶、關節摺痕與不對稱皺褶）
    function createWrinkledLimbGeo(ThreeMod, geoBucket, length, rStartW, rStartT, rEndW, rEndT, seedOffset) {
        const nu = 36;
        const nv = 32;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];
        const sBase = 3100 + (seedOffset || 0) * 131;

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const span = t * length;
            const belly = 1.0 + 0.065 * Math.sin(t * Math.PI);
            const rw = lerpNum(rStartW, rEndW, t) * belly;
            const rt = lerpNum(rStartT, rEndT, t) * belly;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);

                // 橫向布料褶皺與斜向拉扯紋理
                const diagFold1 = 0.0042 * Math.sin(t * 28.0 + th * 3.0 + (seedOffset || 0));
                const diagFold2 = 0.0028 * Math.cos(t * 44.0 - th * 5.0 + (seedOffset || 0) * 1.7);
                const cuffBunche = smoothstepNum(0.75, 1.0, t) * 0.0045 * Math.sin(th * 8.0 + t * 50.0);
                const organicWrinkle = (fbm2D(cosT * 2.2 + 1.5, t * 6.5, sBase, 3) - 0.5) * 0.007;

                const foldShift = diagFold1 + diagFold2 + cuffBunche + organicWrinkle;

                const vIdx = i * nv + j;
                positions[vIdx * 3] = (rw + foldShift) * cosT;
                positions[vIdx * 3 + 1] = -span;
                positions[vIdx * 3 + 2] = (rt + foldShift) * sinT;

                uvs[vIdx * 2] = 0.5 + 0.45 * cosT;
                uvs[vIdx * 2 + 1] = 1.0 - t;
            }
        }

        for (let i = 0; i < nu - 1; i++) {
            for (let j = 0; j < nv; j++) {
                const jn = (j + 1) % nv;
                const a = i * nv + j;
                const b = (i + 1) * nv + j;
                const c = (i + 1) * nv + jn;
                const d = i * nv + jn;
                indices.push(a, d, b, b, d, c);
            }
        }

        const geo = new ThreeMod.BufferGeometry();
        geo.setAttribute('position', new ThreeMod.BufferAttribute(positions, 3));
        geo.setAttribute('uv', new ThreeMod.BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    // 雕刻弧形防彈插板與布套護具（避免方塊感）
    function createCurvedArmorPlateGeo(ThreeMod, geoBucket, width, height, radius, arcAngle, startAngle, foldAmp) {
        const nu = 16;
        const nv = 24;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const v = i / (nu - 1);
            const y = (v - 0.5) * height;
            const edgeTaper = 1.0 - 0.08 * Math.pow((v - 0.5) * 2.0, 4);

            for (let j = 0; j < nv; j++) {
                const u = j / (nv - 1);
                const ang = startAngle + (u - 0.5) * arcAngle;
                const wrinkle = (foldAmp || 0.002) * Math.sin(v * 18.0 + u * 8.0);
                const r = radius * edgeTaper + wrinkle;

                const x = Math.sin(ang) * r * (width / (radius * Math.max(0.2, arcAngle)));
                const z = Math.cos(ang) * r;

                const vIdx = i * nv + j;
                positions[vIdx * 3] = x;
                positions[vIdx * 3 + 1] = y;
                positions[vIdx * 3 + 2] = z;

                uvs[vIdx * 2] = u;
                uvs[vIdx * 2 + 1] = v;
            }
        }

        for (let i = 0; i < nu - 1; i++) {
            for (let j = 0; j < nv - 1; j++) {
                const a = i * nv + j;
                const b = (i + 1) * nv + j;
                const c = (i + 1) * nv + (j + 1);
                const d = i * nv + (j + 1);
                indices.push(a, d, b, b, d, c);
            }
        }

        const geo = new ThreeMod.BufferGeometry();
        geo.setAttribute('position', new ThreeMod.BufferAttribute(positions, 3));
        geo.setAttribute('uv', new ThreeMod.BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    function createFingerPhalanxGeo(ThreeMod, geoBucket, len, rStart, rEnd) {
        const nu = 10;
        const nv = 14;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const zPos = -t * len;
            const pad = 1.0 + 0.15 * Math.sin(t * Math.PI);
            const r = lerpNum(rStart, rEnd, t) * pad;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);
                const vIdx = i * nv + j;
                positions[vIdx * 3] = r * cosT;
                positions[vIdx * 3 + 1] = r * 0.92 * sinT;
                positions[vIdx * 3 + 2] = zPos;

                uvs[vIdx * 2] = 0.5 + 0.45 * cosT;
                uvs[vIdx * 2 + 1] = 1.0 - t;
            }
        }

        for (let i = 0; i < nu - 1; i++) {
            for (let j = 0; j < nv; j++) {
                const jn = (j + 1) % nv;
                const a = i * nv + j;
                const b = (i + 1) * nv + j;
                const c = (i + 1) * nv + jn;
                const d = i * nv + jn;
                indices.push(a, b, d, b, c, d);
            }
        }

        const geo = new ThreeMod.BufferGeometry();
        geo.setAttribute('position', new ThreeMod.BufferAttribute(positions, 3));
        geo.setAttribute('uv', new ThreeMod.BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    function createEnemyGeometriesBundle(ThreeMod, geoBucket) {
        const torsoGeo = createWrinkledTorsoGeo(ThreeMod, geoBucket);

        const lUpperArmGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.27, 0.066, 0.060, 0.055, 0.050, 1);
        const rUpperArmGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.27, 0.065, 0.059, 0.054, 0.049, 2);
        const lForearmGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.25, 0.055, 0.049, 0.042, 0.037, 3);
        const rForearmGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.25, 0.054, 0.048, 0.041, 0.036, 4);

        const lThighGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.39, 0.090, 0.082, 0.073, 0.067, 5);
        const rThighGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.39, 0.089, 0.081, 0.072, 0.066, 6);
        const lShinGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.35, 0.070, 0.065, 0.049, 0.046, 7);
        const rShinGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.35, 0.069, 0.064, 0.048, 0.045, 8);

        const frontPlateGeo = createCurvedArmorPlateGeo(ThreeMod, geoBucket, 0.33, 0.34, 0.225, Math.PI * 0.72, Math.PI, 0.0025);
        const backPlateGeo = createCurvedArmorPlateGeo(ThreeMod, geoBucket, 0.34, 0.36, 0.222, Math.PI * 0.74, 0, 0.0025);
        const groinApronGeo = createCurvedArmorPlateGeo(ThreeMod, geoBucket, 0.17, 0.13, 0.165, Math.PI * 0.46, Math.PI, 0.004);

        const jointSphereGeo = new ThreeMod.SphereGeometry(0.056, 16, 14);
        const kneeArmorGeo = new ThreeMod.SphereGeometry(0.076, 16, 14);
        kneeArmorGeo.scale(0.96, 0.88, 0.76);

        const phalanxGeo = createFingerPhalanxGeo(ThreeMod, geoBucket, 0.017, 0.0082, 0.0072);
        const knuckleSphereGeo = new ThreeMod.SphereGeometry(0.0085, 10, 8);

        geoBucket.push(
            torsoGeo,
            lUpperArmGeo,
            rUpperArmGeo,
            lForearmGeo,
            rForearmGeo,
            lThighGeo,
            rThighGeo,
            lShinGeo,
            rShinGeo,
            frontPlateGeo,
            backPlateGeo,
            groinApronGeo,
            jointSphereGeo,
            kneeArmorGeo,
            phalanxGeo,
            knuckleSphereGeo
        );

        return {
            torsoGeo: torsoGeo,
            lUpperArmGeo: lUpperArmGeo,
            rUpperArmGeo: rUpperArmGeo,
            lForearmGeo: lForearmGeo,
            rForearmGeo: rForearmGeo,
            lThighGeo: lThighGeo,
            rThighGeo: rThighGeo,
            lShinGeo: lShinGeo,
            rShinGeo: rShinGeo,
            frontPlateGeo: frontPlateGeo,
            backPlateGeo: backPlateGeo,
            groinApronGeo: groinApronGeo,
            jointSphereGeo: jointSphereGeo,
            kneeArmorGeo: kneeArmorGeo,
            phalanxGeo: phalanxGeo,
            knuckleSphereGeo: knuckleSphereGeo
        };
    }

    function buildSculptedHand(ThreeMod, parentGroup, sideSign, geos, mats) {
        const handGroup = new ThreeMod.Group();
        handGroup.scale.set(1.18, 1.18, 1.18);
        parentGroup.add(handGroup);

        const wristBand = new ThreeMod.Mesh(
            new ThreeMod.CylinderGeometry(0.041, 0.043, 0.018, 16),
            mats.gloveDark
        );
        wristBand.position.set(0, -0.005, 0);
        handGroup.add(wristBand);

        const palmMesh = new ThreeMod.Mesh(
            new ThreeMod.SphereGeometry(0.044, 16, 14),
            mats.gloveDark
        );
        palmMesh.scale.set(0.92, 0.56, 1.24);
        palmMesh.position.set(0, -0.036, -0.028);
        handGroup.add(palmMesh);

        for (let i = 0; i < 4; i++) {
            const xOff = (-1.5 + i) * 0.017;
            const knuckleArmor = new ThreeMod.Mesh(
                new ThreeMod.BoxGeometry(0.015, 0.009, 0.016),
                mats.gloveArmor
            );
            knuckleArmor.position.set(xOff, -0.022, -0.064);
            handGroup.add(knuckleArmor);

            const fRoot = new ThreeMod.Group();
            fRoot.position.set(xOff, -0.032, -0.072);
            fRoot.rotation.x = 0.72;
            handGroup.add(fRoot);

            const seg1 = new ThreeMod.Mesh(geos.phalanxGeo, mats.gloveDark);
            fRoot.add(seg1);

            const j2 = new ThreeMod.Group();
            j2.position.set(0, 0, -0.017);
            j2.rotation.x = 0.55;
            fRoot.add(j2);

            const k2 = new ThreeMod.Mesh(geos.knuckleSphereGeo, mats.gloveArmor);
            j2.add(k2);

            const seg2 = new ThreeMod.Mesh(geos.phalanxGeo, mats.gloveDark);
            j2.add(seg2);
        }

        const thumbPivot = new ThreeMod.Group();
        thumbPivot.position.set(sideSign * 0.036, -0.030, -0.024);
        thumbPivot.rotation.set(0.45, sideSign * -0.42, sideSign * 0.25);
        handGroup.add(thumbPivot);

        const thumbSeg1 = new ThreeMod.Mesh(geos.phalanxGeo, mats.gloveArmor);
        thumbSeg1.scale.set(1.18, 1.15, 1.12);
        thumbPivot.add(thumbSeg1);

        const thumbTip = new ThreeMod.Group();
        thumbTip.position.set(0, 0, -0.017);
        thumbTip.rotation.x = 0.35;
        thumbPivot.add(thumbTip);

        const thumbSeg2 = new ThreeMod.Mesh(geos.phalanxGeo, mats.gloveDark);
        thumbSeg2.scale.set(1.12, 1.10, 1.05);
        thumbTip.add(thumbSeg2);

        return handGroup;
    }

    // 建出與玩家同款的 M4A1 URGI 步槍組件（上下機匣、沙色六角護木、彈匣、火帽與槍托）
    function buildEnemyM4UrgiRifle(THREE, m) {
        const rifleGroup = new THREE.Group();
        rifleGroup.name = 'EnemyM4UrgiRifle';

        const upperRec = new THREE.Mesh(
            new THREE.BoxGeometry(0.046, 0.05, 0.21),
            m.m4Receiver
        );
        upperRec.position.set(0, 0.008, -0.05);
        upperRec.castShadow = true;
        rifleGroup.add(upperRec);

        const lowerRec = new THREE.Mesh(
            new THREE.BoxGeometry(0.042, 0.042, 0.17),
            m.m4Receiver
        );
        lowerRec.position.set(0, -0.026, -0.036);
        lowerRec.castShadow = true;
        rifleGroup.add(lowerRec);

        const grip = new THREE.Mesh(
            new THREE.BoxGeometry(0.034, 0.09, 0.044),
            m.m4Receiver
        );
        grip.position.set(0, -0.076, -0.006);
        grip.rotation.x = 0.24;
        rifleGroup.add(grip);

        const hgGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.34, 6);
        hgGeo.rotateX(Math.PI / 2);
        hgGeo.rotateZ(Math.PI / 6);
        const handguard = new THREE.Mesh(hgGeo, m.m4SandRail);
        handguard.scale.set(1.06, 0.96, 1.0);
        handguard.position.set(0, 0.01, -0.315);
        handguard.castShadow = true;
        rifleGroup.add(handguard);

        const barrel = new THREE.Mesh(
            new THREE.CylinderGeometry(0.01, 0.012, 0.14, 14).rotateX(Math.PI / 2),
            m.m4Barrel
        );
        barrel.position.set(0, 0.012, -0.52);
        rifleGroup.add(barrel);

        const flashHider = new THREE.Mesh(
            new THREE.CylinderGeometry(0.014, 0.014, 0.038, 12).rotateX(Math.PI / 2),
            m.m4Receiver
        );
        flashHider.position.set(0, 0.012, -0.60);
        rifleGroup.add(flashHider);

        const rearSight = new THREE.Mesh(
            new THREE.BoxGeometry(0.024, 0.022, 0.014),
            m.m4Receiver
        );
        rearSight.position.set(0, 0.048, 0.03);
        rifleGroup.add(rearSight);

        const frontSight = new THREE.Mesh(
            new THREE.BoxGeometry(0.024, 0.022, 0.014),
            m.m4Receiver
        );
        frontSight.position.set(0, 0.048, -0.46);
        rifleGroup.add(frontSight);

        const bufferTube = new THREE.Mesh(
            new THREE.CylinderGeometry(0.014, 0.014, 0.18, 12).rotateX(Math.PI / 2),
            m.m4Receiver
        );
        bufferTube.position.set(0, 0.004, 0.15);
        rifleGroup.add(bufferTube);

        const stockTop = new THREE.Mesh(
            new THREE.BoxGeometry(0.04, 0.016, 0.18),
            m.m4SandRail
        );
        stockTop.position.set(0, 0.018, 0.16);
        rifleGroup.add(stockTop);

        const stockButt = new THREE.Mesh(
            new THREE.BoxGeometry(0.044, 0.125, 0.022),
            m.m4Receiver
        );
        stockButt.position.set(0, -0.034, 0.25);
        rifleGroup.add(stockButt);

        const mag = new THREE.Mesh(
            new THREE.BoxGeometry(0.036, 0.148, 0.07),
            m.m4Mag
        );
        mag.position.set(0, -0.108, -0.084);
        mag.rotation.x = 0.14;
        mag.castShadow = true;
        rifleGroup.add(mag);

        return rifleGroup;
    }

    class SoldierRigEntity {
        constructor(id, scene, materials, geometries, spawnPos) {
            const THREE = global.THREE;
            this.id = id || ('enemy_' + Math.random().toString(36).slice(2, 8));
            this.scene = scene;
            this.materials = materials;
            this.geometries = geometries;

            this.position = {
                x: spawnPos && typeof spawnPos.x === 'number' ? spawnPos.x : 0,
                y: spawnPos && typeof spawnPos.y === 'number' ? spawnPos.y : 0,
                z: spawnPos && typeof spawnPos.z === 'number' ? spawnPos.z : -18
            };
            this.yaw = spawnPos && typeof spawnPos.yaw === 'number' ? spawnPos.yaw : 0;

            this.alive = true;
            this.isCrouching = false;
            this.isPeeking = false;
            this.peekSide = 1;
            this.nvgDeployed = false;
            this._peekBlend = 0;
            this._nvgBlend = 0;
            this._walkPhase = Math.random() * Math.PI * 2;
            this._hitFlashTimer = 0;
            this._deathTimer = 0;
            this._flashTargets = [];

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = 'EnemySoldier_' + this.id;
            this.rootGroup.position.set(this.position.x, this.position.y, this.position.z);
            this.rootGroup.rotation.y = this.yaw;

            this.bodyPivot = new THREE.Group();
            this.rootGroup.add(this.bodyPivot);

            this._buildParts();

            if (this.scene) {
                this.scene.add(this.rootGroup);
            }
        }

        _buildParts() {
            const THREE = global.THREE;
            const m = this.materials;
            const g = this.geometries;

            // --- 1. 褶皺軀幹、護領、弧形防彈衣與不對稱戰術腰掛 ---
            this.torsoMesh = new THREE.Mesh(g.torsoGeo, m.uniform);
            this.torsoMesh.position.set(0, 1.13, 0);
            this.torsoMesh.castShadow = true;
            this.torsoMesh.receiveShadow = true;
            this.bodyPivot.add(this.torsoMesh);

            const neckMesh = new THREE.Mesh(
                new THREE.CylinderGeometry(0.074, 0.092, 0.13, 18),
                m.balaclava
            );
            neckMesh.position.set(0, 1.44, 0.005);
            this.bodyPivot.add(neckMesh);

            // 領圍布料皺褶環
            for (let c = 0; c < 3; c++) {
                const foldRing = new THREE.Mesh(
                    new THREE.TorusGeometry(0.095 - c * 0.004, 0.011, 10, 22).rotateX(Math.PI / 2),
                    c === 0 ? m.armorTan : m.balaclava
                );
                foldRing.position.set(0, 1.41 + c * 0.016, 0.004);
                foldRing.rotation.z = (c - 1) * 0.04;
                this.bodyPivot.add(foldRing);
            }

            const frontPlate = new THREE.Mesh(g.frontPlateGeo, m.armorOlive);
            frontPlate.position.set(0, 1.21, -0.006);
            frontPlate.castShadow = true;
            this.bodyPivot.add(frontPlate);

            const backPlate = new THREE.Mesh(g.backPlateGeo, m.armorOlive);
            backPlate.position.set(0, 1.21, 0.008);
            backPlate.castShadow = true;
            this.bodyPivot.add(backPlate);

            // 不對稱肩部扣具與護墊
            for (const side of [-1, 1]) {
                const buckle = new THREE.Mesh(
                    new THREE.BoxGeometry(0.056, 0.022, 0.096),
                    side > 0 ? m.armorTan : m.pouchTan
                );
                buckle.position.set(side * 0.118, 1.388, -0.018);
                buckle.rotation.set(side * 0.03, 0, side * 0.22);
                this.bodyPivot.add(buckle);

                const deltoidPad = new THREE.Mesh(
                    new THREE.SphereGeometry(0.084, 16, 14),
                    side > 0 ? m.armorTan : m.armorOlive
                );
                deltoidPad.scale.set(1.08, 0.85, 0.96);
                deltoidPad.position.set(side * 0.248, 1.335, side > 0 ? -0.006 : 0.004);
                deltoidPad.castShadow = true;
                this.bodyPivot.add(deltoidPad);

                const vestSideMag = new THREE.Mesh(
                    new THREE.BoxGeometry(0.032, 0.116, 0.056),
                    side > 0 ? m.pouchDark : m.pouchTan
                );
                vestSideMag.position.set(side * 0.216, 1.12, side > 0 ? -0.048 : -0.036);
                vestSideMag.rotation.set(side * 0.04, side * 0.35, -side * 0.03);
                this.bodyPivot.add(vestSideMag);
            }

            // 不對稱胸前彈匣袋與通訊線扣
            const chestOffsets = [-0.155, -0.052, 0.054, 0.156];
            for (let i = 0; i < chestOffsets.length; i++) {
                const xOff = chestOffsets[i];
                const yShift = (i % 2 === 0 ? 0.005 : -0.004);
                const magPouch = new THREE.Mesh(
                    new THREE.BoxGeometry(0.043, 0.128, 0.034),
                    i === 1 ? m.pouchTan : m.pouchDark
                );
                magPouch.position.set(xOff, 1.15 + yShift, -0.165);
                magPouch.rotation.set((i - 1.5) * 0.02, (i - 1.5) * -0.04, (i - 1.5) * 0.025);
                magPouch.castShadow = true;
                this.bodyPivot.add(magPouch);

                const strap = new THREE.Mesh(
                    new THREE.BoxGeometry(0.045, 0.018, 0.037),
                    m.armorTan
                );
                strap.position.set(xOff, 1.196 + yShift, -0.165);
                strap.rotation.copy(magPouch.rotation);
                this.bodyPivot.add(strap);
            }

            // 弧形垂墜腹甲護板
            const groinApron = new THREE.Mesh(g.groinApronGeo, m.armorTan);
            groinApron.position.set(0, 0.885, -0.015);
            groinApron.rotation.x = 0.22;
            groinApron.castShadow = true;
            this.bodyPivot.add(groinApron);

            // 戰術腰帶與不對稱腰掛彈匣／雜物袋
            const beltGeo = new THREE.CylinderGeometry(0.19, 0.184, 0.076, 24);
            beltGeo.scale(1.08, 1.0, 0.78);
            const beltMesh = new THREE.Mesh(beltGeo, m.pouchDark);
            beltMesh.position.set(0, 0.84, 0);
            beltMesh.castShadow = true;
            this.bodyPivot.add(beltMesh);

            const beltPouches = [
                { x: -0.165, z: -0.125, w: 0.052, h: 0.108, d: 0.04, rotY: 0.35, mat: m.pouchTan },
                { x: -0.085, z: -0.155, w: 0.046, h: 0.102, d: 0.038, rotY: 0.12, mat: m.pouchDark },
                { x: 0.095, z: -0.152, w: 0.048, h: 0.106, d: 0.04, rotY: -0.18, mat: m.armorTan },
                { x: 0.178, z: -0.112, w: 0.056, h: 0.112, d: 0.044, rotY: -0.45, mat: m.pouchDark }
            ];
            for (let bIdx = 0; bIdx < beltPouches.length; bIdx++) {
                const bp = beltPouches[bIdx];
                const bMesh = new THREE.Mesh(
                    new THREE.BoxGeometry(bp.w, bp.h, bp.d),
                    bp.mat
                );
                bMesh.position.set(bp.x, 0.822, bp.z);
                bMesh.rotation.set(0.04, bp.rotY, (bIdx % 2 === 0 ? 0.03 : -0.03));
                bMesh.castShadow = true;
                this.bodyPivot.add(bMesh);
            }

            const utilityPouch = new THREE.Mesh(
                new THREE.BoxGeometry(0.07, 0.118, 0.108),
                m.armorTan
            );
            utilityPouch.position.set(-0.224, 0.822, 0.012);
            utilityPouch.rotation.set(-0.04, 0.08, 0.05);
            utilityPouch.castShadow = true;
            this.bodyPivot.add(utilityPouch);

            // --- 2. 頭部、戰術頭套、作戰頭盔、護目鏡與雙筒夜視儀 ---
            this.headGroup = new THREE.Group();
            this.headGroup.position.set(0, SOLDIER_SPECS.headCenterY, 0);
            this.bodyPivot.add(this.headGroup);

            const skullGeo = new THREE.SphereGeometry(0.126, 24, 20);
            skullGeo.scale(0.92, 1.14, 1.08);
            this.headMesh = new THREE.Mesh(skullGeo, m.balaclava);
            this.headMesh.position.set(0, 0, 0.004);
            this.headMesh.castShadow = true;
            this.headGroup.add(this.headMesh);

            const jawGeo = new THREE.SphereGeometry(0.098, 18, 14);
            jawGeo.scale(0.94, 0.82, 1.04);
            const jawMesh = new THREE.Mesh(jawGeo, m.balaclava);
            jawMesh.position.set(0, -0.074, -0.014);
            this.headGroup.add(jawMesh);

            const helmetGeo = new THREE.SphereGeometry(0.146, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.65);
            helmetGeo.scale(0.96, 1.05, 1.12);
            const helmetMesh = new THREE.Mesh(helmetGeo, m.helmet);
            helmetMesh.position.set(0, 0.022, 0.012);
            helmetMesh.castShadow = true;
            this.headGroup.add(helmetMesh);

            const helmetRim = new THREE.Mesh(
                new THREE.TorusGeometry(0.135, 0.011, 10, 24).rotateX(Math.PI / 2),
                m.helmetTan
            );
            helmetRim.scale.set(0.96, 1.12, 1.0);
            helmetRim.position.set(0, 0.014, 0.012);
            this.headGroup.add(helmetRim);

            const goggleFrame = new THREE.Mesh(
                new THREE.BoxGeometry(0.212, 0.052, 0.028),
                m.goggleFrame
            );
            goggleFrame.position.set(0, 0.012, -0.126);
            this.headGroup.add(goggleFrame);

            const goggleLens = new THREE.Mesh(
                new THREE.BoxGeometry(0.19, 0.036, 0.012),
                m.goggleAmber
            );
            goggleLens.position.set(0, 0.012, -0.141);
            this.headGroup.add(goggleLens);

            const nvgMount = new THREE.Mesh(
                new THREE.BoxGeometry(0.056, 0.046, 0.028),
                m.helmetTan
            );
            nvgMount.position.set(0, 0.072, -0.144);
            nvgMount.rotation.x = -0.18;
            this.headGroup.add(nvgMount);

            this.nvgPivot = new THREE.Group();
            this.nvgPivot.position.set(0, 0.088, -0.155);
            this.nvgPivot.rotation.x = -0.78;
            this.headGroup.add(this.nvgPivot);

            const nvgBridge = new THREE.Mesh(
                new THREE.BoxGeometry(0.086, 0.022, 0.032),
                m.nvgHousing
            );
            this.nvgPivot.add(nvgBridge);

            for (const side of [-1, 1]) {
                const tube = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.021, 0.023, 0.072, 14).rotateX(Math.PI / 2),
                    m.nvgHousing
                );
                tube.position.set(side * 0.032, -0.004, -0.042);
                this.nvgPivot.add(tube);

                const lens = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.017, 0.017, 0.01, 14).rotateX(Math.PI / 2),
                    m.nvgOptic
                );
                lens.position.set(side * 0.032, -0.004, -0.078);
                this.nvgPivot.add(lens);

                const earCup = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.044, 0.044, 0.026, 16).rotateZ(Math.PI / 2),
                    m.armorOlive
                );
                earCup.position.set(side * 0.128, -0.012, 0.012);
                this.headGroup.add(earCup);

                const sideRail = new THREE.Mesh(
                    new THREE.BoxGeometry(0.014, 0.02, 0.115),
                    m.m4Barrel
                );
                sideRail.position.set(side * 0.138, 0.035, 0.005);
                this.headGroup.add(sideRail);
            }

            // --- 3. 褶皺四肢、雕刻手套與同款 M4A1 URGI ---
            this.leftArmPivot = new THREE.Group();
            this.leftArmPivot.position.set(-0.252, 1.32, 0);

            const lUpperMesh = new THREE.Mesh(g.lUpperArmGeo, m.sleeve);
            lUpperMesh.rotation.x = -0.62;
            lUpperMesh.castShadow = true;
            this.leftArmPivot.add(lUpperMesh);

            const lElbowJoint = new THREE.Mesh(g.jointSphereGeo, m.armorTan);
            lElbowJoint.position.set(0.01, -0.22, -0.14);
            this.leftArmPivot.add(lElbowJoint);

            const lForearmMesh = new THREE.Mesh(g.lForearmGeo, m.sleeve);
            lForearmMesh.position.set(0.01, -0.22, -0.14);
            lForearmMesh.rotation.set(-1.12, 0.22, 0);
            lForearmMesh.castShadow = true;
            this.leftArmPivot.add(lForearmMesh);

            const lHand = buildSculptedHand(THREE, this.leftArmPivot, -1, g, m);
            lHand.position.set(0.062, -0.28, -0.34);
            lHand.rotation.set(-0.4, 0.25, 0.2);

            this.bodyPivot.add(this.leftArmPivot);

            this.rightArmPivot = new THREE.Group();
            this.rightArmPivot.position.set(0.252, 1.32, 0);

            const rUpperMesh = new THREE.Mesh(g.rUpperArmGeo, m.sleeve);
            rUpperMesh.rotation.x = -0.46;
            rUpperMesh.castShadow = true;
            this.rightArmPivot.add(rUpperMesh);

            const rElbowJoint = new THREE.Mesh(g.jointSphereGeo, m.armorTan);
            rElbowJoint.position.set(0, -0.22, -0.07);
            this.rightArmPivot.add(rElbowJoint);

            const rForearmMesh = new THREE.Mesh(g.rForearmGeo, m.sleeve);
            rForearmMesh.position.set(0, -0.22, -0.07);
            rForearmMesh.rotation.set(-1.05, -0.18, 0);
            rForearmMesh.castShadow = true;
            this.rightArmPivot.add(rForearmMesh);

            const rHand = buildSculptedHand(THREE, this.rightArmPivot, 1, g, m);
            rHand.position.set(-0.042, -0.29, -0.27);
            rHand.rotation.set(-0.35, -0.2, -0.2);

            const m4Rifle = buildEnemyM4UrgiRifle(THREE, m);
            m4Rifle.position.set(-0.055, -0.30, -0.31);
            m4Rifle.rotation.y = 0.08;
            this.rightArmPivot.add(m4Rifle);

            this.bodyPivot.add(this.rightArmPivot);

            // --- 4. 褶皺長褲、護膝、戰術快拔槍套與作戰靴 ---
            this.leftLegPivot = new THREE.Group();
            this.leftLegPivot.position.set(-0.118, 0.82, 0);

            const lThighMesh = new THREE.Mesh(g.lThighGeo, m.uniform);
            lThighMesh.castShadow = true;
            this.leftLegPivot.add(lThighMesh);

            const lKneeJoint = new THREE.Mesh(g.kneeArmorGeo, m.armorTan);
            lKneeJoint.position.set(0, -0.38, -0.052);
            this.leftLegPivot.add(lKneeJoint);

            const lShinMesh = new THREE.Mesh(g.lShinGeo, m.uniform);
            lShinMesh.position.set(0, -0.39, 0);
            lShinMesh.castShadow = true;
            this.leftLegPivot.add(lShinMesh);

            const lBoot = new THREE.Mesh(
                new THREE.BoxGeometry(0.098, 0.074, 0.215),
                m.pouchDark
            );
            lBoot.position.set(0, -0.765, -0.042);
            lBoot.castShadow = true;
            this.leftLegPivot.add(lBoot);

            this.bodyPivot.add(this.leftLegPivot);

            this.rightLegPivot = new THREE.Group();
            this.rightLegPivot.position.set(0.118, 0.82, 0);

            const rThighMesh = new THREE.Mesh(g.rThighGeo, m.uniform);
            rThighMesh.castShadow = true;
            this.rightLegPivot.add(rThighMesh);

            // 右大腿戰術快拔槍套與副武器握把
            const holsterMount = new THREE.Mesh(
                new THREE.BoxGeometry(0.036, 0.145, 0.095),
                m.armorTan
            );
            holsterMount.position.set(0.088, -0.175, -0.01);
            holsterMount.castShadow = true;
            this.rightLegPivot.add(holsterMount);

            const holsterShell = new THREE.Mesh(
                new THREE.BoxGeometry(0.042, 0.125, 0.072),
                m.pouchDark
            );
            holsterShell.position.set(0.102, -0.185, -0.01);
            holsterShell.castShadow = true;
            this.rightLegPivot.add(holsterShell);

            const sidearmGrip = new THREE.Mesh(
                new THREE.BoxGeometry(0.026, 0.065, 0.032),
                m.m4Receiver
            );
            sidearmGrip.position.set(0.102, -0.115, 0.012);
            sidearmGrip.rotation.x = 0.25;
            this.rightLegPivot.add(sidearmGrip);

            const rKneeJoint = new THREE.Mesh(g.kneeArmorGeo, m.armorTan);
            rKneeJoint.position.set(0, -0.38, -0.052);
            this.rightLegPivot.add(rKneeJoint);

            const rShinMesh = new THREE.Mesh(g.rShinGeo, m.uniform);
            rShinMesh.position.set(0, -0.39, 0);
            rShinMesh.castShadow = true;
            this.rightLegPivot.add(rShinMesh);

            const rBoot = new THREE.Mesh(
                new THREE.BoxGeometry(0.098, 0.074, 0.215),
                m.pouchDark
            );
            rBoot.position.set(0, -0.765, -0.042);
            rBoot.castShadow = true;
            this.rightLegPivot.add(rBoot);

            this.bodyPivot.add(this.rightLegPivot);

            this._flashTargets = [
                { mesh: this.torsoMesh, origMat: m.uniform },
                { mesh: frontPlate, origMat: m.armorOlive },
                { mesh: backPlate, origMat: m.armorOlive },
                { mesh: this.headMesh, origMat: m.balaclava },
                { mesh: helmetMesh, origMat: m.helmet },
                { mesh: lThighMesh, origMat: m.uniform },
                { mesh: rThighMesh, origMat: m.uniform }
            ];
        }

        triggerHitFlash() {
            this._hitFlashTimer = 0.09;
            if (!this.materials || !this.materials.hitFlash) return;
            for (let i = 0; i < this._flashTargets.length; i++) {
                const item = this._flashTargets[i];
                if (item && item.mesh) {
                    item.mesh.material = this.materials.hitFlash;
                }
            }
        }

        _restoreFlashMaterials() {
            for (let i = 0; i < this._flashTargets.length; i++) {
                const item = this._flashTargets[i];
                if (item && item.mesh && item.origMat) {
                    item.mesh.material = item.origMat;
                }
            }
        }

        markDead() {
            this.alive = false;
            this._deathTimer = 0;
        }

        setPose(x, y, z, yaw, isCrouching, isPeeking, peekSide, nvgDeployed) {
            this.position.x = x;
            this.position.y = y;
            this.position.z = z;
            if (typeof yaw === 'number') {
                this.yaw = yaw;
            }
            if (typeof isCrouching === 'boolean') {
                this.isCrouching = isCrouching;
            }
            if (typeof isPeeking === 'boolean') {
                this.isPeeking = isPeeking;
            }
            if (typeof peekSide === 'number' && peekSide !== 0) {
                this.peekSide = peekSide > 0 ? 1 : -1;
            }
            if (typeof nvgDeployed === 'boolean') {
                this.nvgDeployed = nvgDeployed;
            }
        }

        update(deltaTime, moveSpeed) {
            const dt = clampNum(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);

            if (this._hitFlashTimer > 0) {
                this._hitFlashTimer = Math.max(0, this._hitFlashTimer - dt);
                if (this._hitFlashTimer <= 0) {
                    this._restoreFlashMaterials();
                }
            }

            if (!this.alive) {
                this._deathTimer += dt;
                const fallAngle = Math.min(Math.PI * 0.5, this._deathTimer * 6.5);
                this.bodyPivot.rotation.x = -fallAngle;
                if (this._deathTimer > 1.4) {
                    this.rootGroup.visible = false;
                }
                return;
            }

            this.rootGroup.visible = true;
            this.rootGroup.position.set(this.position.x, this.position.y, this.position.z);
            this.rootGroup.rotation.y = this.yaw;

            const targetBodyY = this.isCrouching ? -0.35 : 0;
            this.bodyPivot.position.y = lerpNum(this.bodyPivot.position.y, targetBodyY, 1 - Math.exp(-12 * dt));
            this.bodyPivot.rotation.x = 0;

            const peekTarget = this.isPeeking ? 1.0 : 0.0;
            this._peekBlend = lerpNum(this._peekBlend, peekTarget, 1 - Math.exp(-14 * dt));
            const pDir = this.peekSide >= 0 ? 1 : -1;
            this.bodyPivot.position.x = pDir * 0.13 * this._peekBlend;
            this.bodyPivot.rotation.z = -pDir * 0.22 * this._peekBlend;
            if (this.headGroup) {
                this.headGroup.position.x = pDir * 0.05 * this._peekBlend;
                this.headGroup.rotation.z = -pDir * 0.14 * this._peekBlend;
            }

            const nvgTarget = this.nvgDeployed ? 1.0 : 0.0;
            this._nvgBlend = lerpNum(this._nvgBlend, nvgTarget, 1 - Math.exp(-12 * dt));
            if (this.nvgPivot) {
                this.nvgPivot.rotation.x = lerpNum(-0.78, 0.06, this._nvgBlend);
            }

            const spd = typeof moveSpeed === 'number' ? moveSpeed : 0;
            if (spd > 0.25) {
                this._walkPhase += (5.5 + spd * 1.4) * dt;
                const swing = Math.sin(this._walkPhase) * clampNum(spd * 0.12, 0.08, 0.55);
                this.leftLegPivot.rotation.x = swing;
                this.rightLegPivot.rotation.x = -swing;
                this.leftArmPivot.rotation.x = -swing * 0.55;
            } else {
                const rest = Math.exp(-10 * dt);
                this.leftLegPivot.rotation.x *= rest;
                this.rightLegPivot.rotation.x *= rest;
                this.leftArmPivot.rotation.x *= rest;
            }
        }

        getHitVolumes() {
            const crouchOffset = this.isCrouching ? -0.35 : 0;
            const peekX = this.position.x + (this.peekSide >= 0 ? 1 : -1) * 0.13 * this._peekBlend;
            return {
                id: this.id,
                alive: this.alive,
                radius: SOLDIER_SPECS.radius,
                position: { x: this.position.x, y: this.position.y, z: this.position.z },
                head: {
                    x: peekX,
                    y: this.position.y + SOLDIER_SPECS.headCenterY + crouchOffset,
                    z: this.position.z,
                    radius: SOLDIER_SPECS.headRadius
                },
                torso: {
                    minY: this.position.y + 0.15,
                    maxY: this.position.y + 1.42 + crouchOffset,
                    radius: SOLDIER_SPECS.radius
                }
            };
        }

        dispose() {
            if (this.rootGroup && this.rootGroup.parent) {
                this.rootGroup.parent.remove(this.rootGroup);
            }
            this.rootGroup = null;
        }
    }

    class EnemySoldierMesh {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.entities = new Map();
            this._materials = null;
            this._geometries = null;
            this._textures = [];
            this._unsubscribers = [];
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('26_enemy_soldier_mesh.js 需要 THREE 全域物件');
            }

            const opts = options || {};
            this.scene = opts.scene || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getScene()) || null;

            if (!this.scene) {
                throw new Error('26_enemy_soldier_mesh.js 找不到有效的 Three.js Scene');
            }

            this.clearAll();

            this._materials = createEnemyMaterialsBundle(THREE, [], this._textures);
            this._geometries = createEnemyGeometriesBundle(THREE, []);

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        _bindEvents() {
            if (!EventBus || !Events) return;

            if (Events.ENEMY_HIT) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_HIT, (payload) => {
                        const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (!id) return;
                        const ent = this.entities.get(id);
                        if (ent && ent.alive) {
                            ent.triggerHitFlash();
                        }
                    })
                );
            }

            if (Events.ENEMY_KILL) {
                this._unsubscribers.push(
                    EventBus.on(Events.ENEMY_KILL, (payload) => {
                        const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
                        if (!id) return;
                        const ent = this.entities.get(id);
                        if (ent) {
                            ent.markDead();
                        }
                    })
                );
            }

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this.clearAll();
                    })
                );
            }
        }

        _syncEntityFromExternalSources(ent) {
            const loco = TacticalWarfare.EnemyWarzoneLocomotion;
            const ai = TacticalWarfare.EnemyTacticalAI;
            const sources = [loco, ai];

            for (let i = 0; i < sources.length; i++) {
                const src = sources[i];
                if (!src) continue;

                let rec = null;
                if (typeof src.getEnemyState === 'function') {
                    rec = src.getEnemyState(ent.id);
                } else if (src.states && typeof src.states.get === 'function') {
                    rec = src.states.get(ent.id);
                } else if (src.enemies && typeof src.enemies.get === 'function') {
                    rec = src.enemies.get(ent.id);
                } else if (Array.isArray(src.enemies)) {
                    rec = src.enemies.find((item) => item && item.id === ent.id) || null;
                }

                if (rec) {
                    const pos = rec.position || rec.pos || rec;
                    if (pos && typeof pos.x === 'number' && typeof pos.z === 'number') {
                        ent.position.x = pos.x;
                        ent.position.y = typeof pos.y === 'number' ? pos.y : ent.position.y;
                        ent.position.z = pos.z;
                    }
                    if (typeof rec.yaw === 'number') {
                        ent.yaw = rec.yaw;
                    }
                    if (typeof rec.isCrouching === 'boolean') {
                        ent.isCrouching = rec.isCrouching;
                    }
                    if (typeof rec.isPeeking === 'boolean') {
                        ent.isPeeking = rec.isPeeking;
                    } else if (typeof rec.peek === 'boolean') {
                        ent.isPeeking = rec.peek;
                    }
                    if (typeof rec.peekSide === 'number' && rec.peekSide !== 0) {
                        ent.peekSide = rec.peekSide > 0 ? 1 : -1;
                    }
                    if (typeof rec.nvgDeployed === 'boolean') {
                        ent.nvgDeployed = rec.nvgDeployed;
                    }
                    if (typeof rec.alive === 'boolean' && !rec.alive && ent.alive) {
                        ent.markDead();
                    }
                    return typeof rec.speed === 'number' ? rec.speed : null;
                }
            }

            if (GameState && typeof GameState.get === 'function') {
                const list = GameState.get('enemies.list', null);
                if (Array.isArray(list)) {
                    const item = list.find((e) => e && e.id === ent.id);
                    if (item && item.position) {
                        ent.position.x = typeof item.position.x === 'number' ? item.position.x : ent.position.x;
                        ent.position.y = typeof item.position.y === 'number' ? item.position.y : ent.position.y;
                        ent.position.z = typeof item.position.z === 'number' ? item.position.z : ent.position.z;
                        if (typeof item.yaw === 'number') ent.yaw = item.yaw;
                        return typeof item.speed === 'number' ? item.speed : null;
                    }
                }
            }

            return null;
        }

        update(deltaTime) {
            const dt = clampNum(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            this.entities.forEach((ent) => {
                if (!ent) return;
                const prevX = ent.position.x;
                const prevZ = ent.position.z;

                const reportedSpeed = this._syncEntityFromExternalSources(ent);
                const dx = ent.position.x - prevX;
                const dz = ent.position.z - prevZ;
                const derivedSpeed = Math.hypot(dx, dz) / dt;
                const moveSpeed = typeof reportedSpeed === 'number' ? reportedSpeed : derivedSpeed;

                ent.update(dt, moveSpeed);
            });
        }

        createSoldier(id, spawnPos) {
            const entity = new SoldierRigEntity(id, this.scene, this._materials, this._geometries, spawnPos);
            this.entities.set(entity.id, entity);
            return entity;
        }

        getSoldier(id) {
            return this.entities.get(id) || null;
        }

        removeSoldier(id) {
            const ent = this.entities.get(id);
            if (ent) {
                ent.dispose();
                this.entities.delete(id);
            }
        }

        getAllSoldiers() {
            return Array.from(this.entities.values());
        }

        clearAll() {
            this.entities.forEach((ent) => {
                ent.dispose();
            });
            this.entities.clear();
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i++) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.clearAll();

            for (let i = 0; i < this._textures.length; i++) {
                const tex = this._textures[i];
                if (tex && typeof tex.dispose === 'function') {
                    tex.dispose();
                }
            }
            this._textures = [];

            if (this._materials) {
                const keys = Object.keys(this._materials);
                for (let i = 0; i < keys.length; i++) {
                    const mat = this._materials[keys[i]];
                    if (mat && typeof mat.dispose === 'function') {
                        mat.dispose();
                    }
                }
                this._materials = null;
            }

            if (this._geometries) {
                const gKeys = Object.keys(this._geometries);
                for (let i = 0; i < gKeys.length; i++) {
                    const geo = this._geometries[gKeys[i]];
                    if (geo && typeof geo.dispose === 'function') {
                        geo.dispose();
                    }
                }
                this._geometries = null;
            }

            this.initialized = false;
        }
    }

    const enemySoldierMeshInstance = new EnemySoldierMesh();

    const moduleExport = {
        EnemySoldierMeshClass: EnemySoldierMesh,
        SoldierRigEntityClass: SoldierRigEntity,
        instance: enemySoldierMeshInstance,
        SOLDIER_SPECS: SOLDIER_SPECS
    };

    TacticalWarfare.EnemySoldierMesh = enemySoldierMeshInstance;
    TacticalWarfare.registerModule('26_enemy_soldier_mesh', moduleExport);
})(window);
