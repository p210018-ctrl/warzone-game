/**
 * ============================================================================
 * 26_enemy_soldier_mesh.js
 * 特勤敵軍立體建模（對齊戰術參考圖結構）：
 * - 實心軍裝軀幹 + 貼身環繞戰術背心（胸板、背板、肩帶、MOLLE 彈匣與腰封）
 * - 頭盔位置上移留出眼部，前方清楚呈現戰術護目鏡與額前雙筒夜視儀
 * - 肩袖、手臂、步槍持握、護膝、腿掛槍套與厚底作戰靴完整接實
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
        radius: 0.46,
        totalHeight: 1.90,
        headCenterY: 1.62,
        headRadius: 0.16,
        torsoCenterY: 1.16,
        torsoHalfHeight: 0.34,
        palette: Object.freeze({
            uniformCharcoal: 0x222428,
            uniformDark: 0x181a1d,
            balaclava: 0x121315,
            vestOlive: 0x4b533b,
            vestCoyote: 0x6f5e42,
            vestCharcoal: 0x26282c,
            webbingTan: 0x8b7754,
            helmetOlive: 0x3a412e,
            helmetEdge: 0x23271d,
            railMatte: 0x181a1d,
            nvgBody: 0x1d1f23,
            nvgMetal: 0x343840,
            nvgLens: 0x174d40,
            goggleFrame: 0x2a2d24,
            goggleLens: 0xc98218,
            gloveMatte: 0x18191c,
            glovePad: 0x494132,
            bootUpper: 0x1f2124,
            bootToe: 0x2b2e33,
            bootSole: 0x121315,
            bootLace: 0x8d7c60,
            wireMat: 0x131416,
            torchGlow: 0xfff1ba,
            gunMetal: 0x1c1e22,
            gunTan: 0x9f7f4c,
            gunBarrel: 0x2b3038,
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
        const oct = octaves || 3;
        for (let i = 0; i < oct; i++) {
            sum += amp * valueNoise2D(x * freq, y * freq, seed + i * 97);
            norm += amp;
            amp *= 0.5;
            freq *= 2.03;
        }
        return sum / Math.max(1e-5, norm);
    }

    function buildTacticalPBRTextures(ThreeMod, texBucket, opts) {
        if (!ThreeMod || typeof document === 'undefined') {
            return { map: null, normalMap: null, roughnessMap: null };
        }
        const cfg = opts || {};
        const size = 256;
        const seed = (cfg.seed || 5107) >>> 0;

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
            return { map: null, normalMap: null, roughnessMap: null };
        }

        const colors = cfg.colors || [
            [38, 40, 44],
            [52, 55, 60],
            [66, 68, 70],
            [28, 30, 34]
        ];

        const cImg = cCtx.createImageData(size, size);
        const rImg = rCtx.createImageData(size, size);
        const heights = new Float32Array(size * size);
        const molleStripe = Boolean(cfg.molleStripe);

        for (let y = 0; y < size; y++) {
            const ny = y / size;
            for (let x = 0; x < size; x++) {
                const nx = x / size;
                const idx = y * size + x;

                const nVal = fbm2D(nx * 4.5, ny * 4.5, seed, 3);
                const cIdx = Math.min(colors.length - 1, Math.floor(nVal * colors.length));
                const base = colors[cIdx];

                const weave = ((x % 8 === 0 || y % 8 === 0) ? 0.08 : 0)
                    + (((x + y) % 4 === 0) ? 0.03 : -0.02);
                const molle = molleStripe
                    ? (Math.sin(ny * Math.PI * 14.0) * 0.22 + (x % 16 === 0 ? -0.12 : 0.03))
                    : (Math.sin(ny * Math.PI * 10.0 + nVal * 2.5) * 0.12);
                const grain = (hash2D(x, y, seed + 53) - 0.5) * 0.09;

                const h = clampNum(0.5 + weave + molle + grain, 0, 1);
                heights[idx] = h;

                const delta = (h - 0.5) * 24;
                const o = idx * 4;
                cImg.data[o] = clampNum(base[0] + delta, 14, 215);
                cImg.data[o + 1] = clampNum(base[1] + delta * 0.98, 14, 215);
                cImg.data[o + 2] = clampNum(base[2] + delta * 0.95, 14, 210);
                cImg.data[o + 3] = 255;

                const rCenter = typeof cfg.roughness === 'number' ? cfg.roughness : 0.72;
                const rVal = clampNum((rCenter - (h - 0.5) * 0.20) * 255, 50, 245);
                rImg.data[o] = rVal;
                rImg.data[o + 1] = rVal;
                rImg.data[o + 2] = rVal;
                rImg.data[o + 3] = 255;
            }
        }

        const nImg = nCtx.createImageData(size, size);
        const nStr = typeof cfg.normalStrength === 'number' ? cfg.normalStrength : 3.2;
        for (let y = 0; y < size; y++) {
            const yp = (y - 1 + size) % size;
            const yn = (y + 1) % size;
            for (let x = 0; x < size; x++) {
                const xp = (x - 1 + size) % size;
                const xn = (x + 1) % size;

                let nx = -(heights[y * size + xn] - heights[y * size + xp]) * nStr;
                let ny = -(heights[yn * size + x] - heights[yp * size + x]) * nStr;
                let nz = 1.0;
                const inv = 1.0 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0);
                nx *= inv;
                ny *= inv;
                nz *= inv;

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
        const rx = cfg.repeatX || 2;
        const ry = cfg.repeatY || 2;
        mapTex.wrapS = mapTex.wrapT = ThreeMod.RepeatWrapping;
        normTex.wrapS = normTex.wrapT = ThreeMod.RepeatWrapping;
        roughTex.wrapS = roughTex.wrapT = ThreeMod.RepeatWrapping;
        mapTex.repeat.set(rx, ry);
        normTex.repeat.set(rx, ry);
        roughTex.repeat.set(rx, ry);

        texBucket.push(mapTex, normTex, roughTex);
        return { map: mapTex, normalMap: normTex, roughnessMap: roughTex };
    }

    function createEnemyMaterialsBundle(ThreeMod, matBucket, texBucket) {
        const p = SOLDIER_SPECS.palette;

        const clothTex = buildTacticalPBRTextures(ThreeMod, texBucket, {
            seed: 5107,
            colors: [
                [34, 36, 40],
                [46, 49, 54],
                [56, 58, 62],
                [26, 28, 32]
            ],
            roughness: 0.84,
            normalStrength: 3.0,
            repeatX: 2,
            repeatY: 2
        });

        const molleTex = buildTacticalPBRTextures(ThreeMod, texBucket, {
            seed: 6211,
            molleStripe: true,
            colors: [
                [70, 77, 55],
                [88, 82, 60],
                [58, 64, 46],
                [98, 85, 60]
            ],
            roughness: 0.72,
            normalStrength: 3.6,
            repeatX: 2,
            repeatY: 2
        });

        const leatherTex = buildTacticalPBRTextures(ThreeMod, texBucket, {
            seed: 7349,
            colors: [
                [32, 34, 38],
                [44, 47, 52],
                [26, 28, 31],
                [52, 55, 60]
            ],
            roughness: 0.58,
            normalStrength: 2.8,
            repeatX: 2,
            repeatY: 2
        });

        const uniformMat = new ThreeMod.MeshStandardMaterial({
            map: clothTex.map,
            normalMap: clothTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.0, 1.0),
            roughnessMap: clothTex.roughnessMap,
            color: p.uniformCharcoal,
            roughness: 0.84,
            metalness: 0.08
        });

        const uniformDarkMat = new ThreeMod.MeshStandardMaterial({
            map: clothTex.map,
            normalMap: clothTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.0, 1.0),
            color: p.uniformDark,
            roughness: 0.86,
            metalness: 0.06
        });

        const balaclavaMat = new ThreeMod.MeshStandardMaterial({
            map: clothTex.map,
            color: p.balaclava,
            roughness: 0.9,
            metalness: 0.05
        });

        const vestOliveMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            normalMap: molleTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.2, 1.2),
            roughnessMap: molleTex.roughnessMap,
            color: p.vestOlive,
            roughness: 0.74,
            metalness: 0.16
        });

        const vestCoyoteMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            normalMap: molleTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.1, 1.1),
            color: p.vestCoyote,
            roughness: 0.7,
            metalness: 0.2
        });

        const vestCharcoalMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            normalMap: molleTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.1, 1.1),
            color: p.vestCharcoal,
            roughness: 0.72,
            metalness: 0.22
        });

        const webbingTanMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            color: p.webbingTan,
            roughness: 0.62,
            metalness: 0.24
        });

        const helmetOliveMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            normalMap: molleTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.0, 1.0),
            color: p.helmetOlive,
            roughness: 0.48,
            metalness: 0.38
        });

        const helmetEdgeMat = new ThreeMod.MeshStandardMaterial({
            color: p.helmetEdge,
            roughness: 0.42,
            metalness: 0.55
        });

        const railMatteMat = new ThreeMod.MeshStandardMaterial({
            color: p.railMatte,
            roughness: 0.36,
            metalness: 0.8
        });

        const nvgBodyMat = new ThreeMod.MeshStandardMaterial({
            color: p.nvgBody,
            roughness: 0.34,
            metalness: 0.82
        });

        const nvgMetalMat = new ThreeMod.MeshStandardMaterial({
            color: p.nvgMetal,
            roughness: 0.28,
            metalness: 0.88
        });

        const nvgLensMat = new ThreeMod.MeshPhysicalMaterial({
            color: p.nvgLens,
            emissive: 0x0b362a,
            emissiveIntensity: 0.45,
            roughness: 0.1,
            metalness: 0.88,
            clearcoat: 0.9
        });

        const goggleFrameMat = new ThreeMod.MeshStandardMaterial({
            color: p.goggleFrame,
            roughness: 0.52,
            metalness: 0.32
        });

        const goggleLensMat = new ThreeMod.MeshPhysicalMaterial({
            color: p.goggleLens,
            roughness: 0.15,
            metalness: 0.68,
            clearcoat: 0.85,
            clearcoatRoughness: 0.08
        });

        const gloveMatteMat = new ThreeMod.MeshStandardMaterial({
            map: leatherTex.map,
            color: p.gloveMatte,
            roughness: 0.66,
            metalness: 0.16
        });

        const glovePadMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            color: p.glovePad,
            roughness: 0.56,
            metalness: 0.26
        });

        const bootUpperMat = new ThreeMod.MeshStandardMaterial({
            map: leatherTex.map,
            normalMap: leatherTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.1, 1.1),
            color: p.bootUpper,
            roughness: 0.6,
            metalness: 0.18
        });

        const bootToeMat = new ThreeMod.MeshStandardMaterial({
            map: leatherTex.map,
            color: p.bootToe,
            roughness: 0.5,
            metalness: 0.25
        });

        const bootSoleMat = new ThreeMod.MeshStandardMaterial({
            map: leatherTex.map,
            color: p.bootSole,
            roughness: 0.86,
            metalness: 0.14
        });

        const bootLaceMat = new ThreeMod.MeshStandardMaterial({
            color: p.bootLace,
            roughness: 0.72,
            metalness: 0.12
        });

        const wireMat = new ThreeMod.MeshStandardMaterial({
            color: p.wireMat,
            roughness: 0.48,
            metalness: 0.25
        });

        const torchGlowMat = new ThreeMod.MeshBasicMaterial({
            color: p.torchGlow
        });

        const gunMetalMat = new ThreeMod.MeshStandardMaterial({
            color: p.gunMetal,
            roughness: 0.34,
            metalness: 0.86
        });

        const gunTanMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            color: p.gunTan,
            roughness: 0.42,
            metalness: 0.6
        });

        const gunBarrelMat = new ThreeMod.MeshStandardMaterial({
            color: p.gunBarrel,
            roughness: 0.26,
            metalness: 0.9
        });

        const hitFlashMat = new ThreeMod.MeshBasicMaterial({ color: p.hitFlash });

        matBucket.push(
            uniformMat, uniformDarkMat, balaclavaMat,
            vestOliveMat, vestCoyoteMat, vestCharcoalMat, webbingTanMat,
            helmetOliveMat, helmetEdgeMat, railMatteMat,
            nvgBodyMat, nvgMetalMat, nvgLensMat,
            goggleFrameMat, goggleLensMat,
            gloveMatteMat, glovePadMat,
            bootUpperMat, bootToeMat, bootSoleMat, bootLaceMat,
            wireMat, torchGlowMat,
            gunMetalMat, gunTanMat, gunBarrelMat, hitFlashMat
        );

        return {
            uniform: uniformMat,
            uniformDark: uniformDarkMat,
            balaclava: balaclavaMat,
            vestOlive: vestOliveMat,
            vestCoyote: vestCoyoteMat,
            vestCharcoal: vestCharcoalMat,
            webbingTan: webbingTanMat,
            helmetOlive: helmetOliveMat,
            helmetEdge: helmetEdgeMat,
            railMatte: railMatteMat,
            nvgBody: nvgBodyMat,
            nvgMetal: nvgMetalMat,
            nvgLens: nvgLensMat,
            goggleFrame: goggleFrameMat,
            goggleLens: goggleLensMat,
            gloveMatte: gloveMatteMat,
            glovePad: glovePadMat,
            bootUpper: bootUpperMat,
            bootToe: bootToeMat,
            bootSole: bootSoleMat,
            bootLace: bootLaceMat,
            wire: wireMat,
            torchGlow: torchGlowMat,
            gunMetal: gunMetalMat,
            gunTan: gunTanMat,
            gunBarrel: gunBarrelMat,
            hitFlash: hitFlashMat
        };
    }

    // 實心立體軍裝軀幹（含上下封蓋，保證沒有中空穿幫）
    function createSolidTorsoGeo(ThreeMod, geoBucket) {
        const nu = 36;
        const nv = 40;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const yPos = lerpNum(-0.30, 0.30, t);

            const waist = 1.0 - 0.08 * Math.exp(-Math.pow((t - 0.28) / 0.16, 2));
            const chest = 1.0 + 0.14 * Math.exp(-Math.pow((t - 0.72) / 0.18, 2));
            const neckTaper = t > 0.84 ? lerpNum(1.0, 0.52, (t - 0.84) / 0.16) : 1.0;

            const rx = 0.192 * waist * chest * neckTaper;
            const rz = 0.142 * waist * (1.0 + 0.12 * Math.sin(t * Math.PI)) * neckTaper;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);
                const noise = (fbm2D(cosT * 2.0 + 1.5, t * 4.0, 1201, 2) - 0.5) * 0.004;

                const idx = i * nv + j;
                positions[idx * 3] = (rx + noise) * cosT;
                positions[idx * 3 + 1] = yPos;
                positions[idx * 3 + 2] = (rz + noise) * sinT;

                uvs[idx * 2] = j / nv;
                uvs[idx * 2 + 1] = t;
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

        // 封閉上下蓋
        const topCenter = nu * nv;
        const botCenter = nu * nv + 1;
        const posArr = new Float32Array((nu * nv + 2) * 3);
        posArr.set(positions);
        posArr[topCenter * 3] = 0;
        posArr[topCenter * 3 + 1] = 0.30;
        posArr[topCenter * 3 + 2] = 0;
        posArr[botCenter * 3] = 0;
        posArr[botCenter * 3 + 1] = -0.30;
        posArr[botCenter * 3 + 2] = 0;

        const uvArr = new Float32Array((nu * nv + 2) * 2);
        uvArr.set(uvs);

        for (let j = 0; j < nv; j++) {
            const jn = (j + 1) % nv;
            const tA = (nu - 1) * nv + j;
            const tB = (nu - 1) * nv + jn;
            indices.push(topCenter, tA, tB);

            const bA = j;
            const bB = jn;
            indices.push(botCenter, bB, bA);
        }

        const geo = new ThreeMod.BufferGeometry();
        geo.setAttribute('position', new ThreeMod.BufferAttribute(posArr, 3));
        geo.setAttribute('uv', new ThreeMod.BufferAttribute(uvArr, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    // 貼身環繞戰術背心殼層（緊貼軀幹外側，不會與身體脫節）
    function createFittedPlateCarrierGeo(ThreeMod, geoBucket) {
        const nu = 22;
        const nv = 40;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const y = lerpNum(-0.18, 0.18, t);
            const neckCut = t > 0.80 ? lerpNum(1.0, 0.68, (t - 0.80) / 0.20) : 1.0;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th); // sinT < 0 前胸，sinT > 0 後背

                const env = Math.sin(clampNum((t - 0.05) / 0.90, 0, 1) * Math.PI);
                const frontBulge = sinT < -0.1 ? Math.pow(-sinT, 1.25) * 0.014 * env : 0;
                const backBulge = sinT > 0.1 ? Math.pow(sinT, 1.25) * 0.012 * env : 0;

                const rx = 0.204 * neckCut * cosT;
                const rz = (0.154 * neckCut + frontBulge + backBulge) * sinT;

                const idx = i * nv + j;
                positions[idx * 3] = rx;
                positions[idx * 3 + 1] = y;
                positions[idx * 3 + 2] = rz;

                uvs[idx * 2] = j / nv;
                uvs[idx * 2 + 1] = t;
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

    // 實心圓柱／橢圓肢體段（含端面封閉，避免中空或側看露底）
    function createSolidLimbGeo(ThreeMod, geoBucket, length, rStartW, rStartT, rEndW, rEndT, seedOffset) {
        const nu = 24;
        const nv = 24;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];
        const sBase = 2100 + (seedOffset || 0) * 113;

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const span = t * length;
            const belly = 1.0 + 0.05 * Math.sin(t * Math.PI);
            const rw = lerpNum(rStartW, rEndW, t) * belly;
            const rt = lerpNum(rStartT, rEndT, t) * belly;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);
                const fold = 0.002 * Math.sin(t * 20.0 + th * 3.0)
                    + (fbm2D(cosT * 1.8 + 1.2, t * 4.5, sBase, 2) - 0.5) * 0.003;

                const idx = i * nv + j;
                positions[idx * 3] = (rw + fold) * cosT;
                positions[idx * 3 + 1] = -span;
                positions[idx * 3 + 2] = (rt + fold) * sinT;

                uvs[idx * 2] = j / nv;
                uvs[idx * 2 + 1] = 1.0 - t;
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

        const topCenter = nu * nv;
        const botCenter = nu * nv + 1;
        const posArr = new Float32Array((nu * nv + 2) * 3);
        posArr.set(positions);
        posArr[topCenter * 3] = 0;
        posArr[topCenter * 3 + 1] = 0;
        posArr[topCenter * 3 + 2] = 0;
        posArr[botCenter * 3] = 0;
        posArr[botCenter * 3 + 1] = -length;
        posArr[botCenter * 3 + 2] = 0;

        const uvArr = new Float32Array((nu * nv + 2) * 2);
        uvArr.set(uvs);

        for (let j = 0; j < nv; j++) {
            const jn = (j + 1) % nv;
            indices.push(topCenter, j, jn);
            const bA = (nu - 1) * nv + j;
            const bB = (nu - 1) * nv + jn;
            indices.push(botCenter, bB, bA);
        }

        const geo = new ThreeMod.BufferGeometry();
        geo.setAttribute('position', new ThreeMod.BufferAttribute(posArr, 3));
        geo.setAttribute('uv', new ThreeMod.BufferAttribute(uvArr, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    // 弧形貼合護具／護目鏡／口袋幾何
    function createCurvedArcGeo(ThreeMod, geoBucket, width, height, radius, arcAngle, centerAngle) {
        const nu = 10;
        const nv = 22;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];
        const cAng = typeof centerAngle === 'number' ? centerAngle : Math.PI;

        for (let i = 0; i < nu; i++) {
            const v = i / (nu - 1);
            const y = (v - 0.5) * height;
            for (let j = 0; j < nv; j++) {
                const u = j / (nv - 1);
                const ang = cAng + (u - 0.5) * arcAngle;
                const x = Math.sin(ang) * radius * (width / Math.max(0.02, radius * arcAngle));
                const z = Math.cos(ang) * radius;

                const idx = i * nv + j;
                positions[idx * 3] = x;
                positions[idx * 3 + 1] = y;
                positions[idx * 3 + 2] = z;
                uvs[idx * 2] = u;
                uvs[idx * 2 + 1] = v;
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

    // 厚實立體作戰靴鞋面（鞋筒 + 腳背 + 腳尖完整封閉，搭配厚底）
    function createSolidBootUpperGeo(ThreeMod, geoBucket) {
        const nu = 28;
        const nv = 32;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const s = i / (nu - 1); // 0 後跟 -> 1 腳尖
            const zCenter = lerpNum(0.068, -0.175, s);
            const heelIn = Math.sin(clampNum(s / 0.22, 0, 1) * Math.PI * 0.5);
            const toeIn = Math.cos(clampNum((s - 0.65) / 0.35, 0, 1) * Math.PI * 0.5);
            const halfW = 0.056 * (0.62 + 0.38 * heelIn) * toeIn;

            const topY = lerpNum(0.115, 0.042, clampNum((s - 0.15) / 0.55, 0, 1))
                + 0.010 * Math.sin(clampNum((s - 0.30) / 0.65, 0, 1) * Math.PI);
            const botY = -0.022;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);
                const yMid = (topY + botY) * 0.5;
                const yHalf = Math.max(0.020, (topY - botY) * 0.5);
                const arch = sinT > 0 ? Math.pow(sinT, 1.1) * 0.014 : 0;

                const idx = i * nv + j;
                positions[idx * 3] = halfW * cosT;
                positions[idx * 3 + 1] = yMid + sinT * yHalf + arch;
                positions[idx * 3 + 2] = zCenter;

                uvs[idx * 2] = j / nv;
                uvs[idx * 2 + 1] = s;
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

        const frontIdx = nu * nv;
        const backIdx = nu * nv + 1;
        const posArr = new Float32Array((nu * nv + 2) * 3);
        posArr.set(positions);
        posArr[frontIdx * 3] = 0;
        posArr[frontIdx * 3 + 1] = 0.008;
        posArr[frontIdx * 3 + 2] = -0.176;
        posArr[backIdx * 3] = 0;
        posArr[backIdx * 3 + 1] = 0.042;
        posArr[backIdx * 3 + 2] = 0.069;

        const uvArr = new Float32Array((nu * nv + 2) * 2);
        uvArr.set(uvs);

        for (let j = 0; j < nv; j++) {
            const jn = (j + 1) % nv;
            indices.push(frontIdx, (nu - 1) * nv + j, (nu - 1) * nv + jn);
            indices.push(backIdx, jn, j);
        }

        const geo = new ThreeMod.BufferGeometry();
        geo.setAttribute('position', new ThreeMod.BufferAttribute(posArr, 3));
        geo.setAttribute('uv', new ThreeMod.BufferAttribute(uvArr, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    function createBootSoleGeo(ThreeMod, geoBucket, scaleW, thick) {
        const shape = new ThreeMod.Shape();
        const w = 0.058 * (scaleW || 1.0);
        shape.moveTo(0, -0.135);
        shape.bezierCurveTo(w * 0.9, -0.135, w, -0.075, w * 0.88, 0.045);
        shape.bezierCurveTo(w * 0.96, 0.115, w * 0.88, 0.175, 0, 0.195);
        shape.bezierCurveTo(-w * 0.88, 0.175, -w * 0.96, 0.115, -w * 0.88, 0.045);
        shape.bezierCurveTo(-w, -0.075, -w * 0.9, -0.135, 0, -0.135);

        const geo = new ThreeMod.ExtrudeGeometry(shape, {
            depth: thick || 0.016,
            bevelEnabled: true,
            bevelSegments: 2,
            steps: 1,
            bevelSize: 0.003,
            bevelThickness: 0.003,
            curveSegments: 18
        });
        geo.rotateX(-Math.PI / 2);
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    function createEnemyGeometriesBundle(ThreeMod, geoBucket) {
        const torsoGeo = createSolidTorsoGeo(ThreeMod, geoBucket);
        const plateCarrierGeo = createFittedPlateCarrierGeo(ThreeMod, geoBucket);

        const upperArmGeo = createSolidLimbGeo(ThreeMod, geoBucket, 0.24, 0.056, 0.052, 0.048, 0.045, 1);
        const forearmGeo = createSolidLimbGeo(ThreeMod, geoBucket, 0.22, 0.048, 0.044, 0.037, 0.034, 2);
        const thighGeo = createSolidLimbGeo(ThreeMod, geoBucket, 0.36, 0.084, 0.078, 0.068, 0.064, 3);
        const shinGeo = createSolidLimbGeo(ThreeMod, geoBucket, 0.32, 0.064, 0.060, 0.050, 0.047, 4);

        const pouchMagGeo = createCurvedArcGeo(ThreeMod, geoBucket, 0.042, 0.096, 0.168, 0.24, Math.PI);
        const pouchAdminGeo = createCurvedArcGeo(ThreeMod, geoBucket, 0.105, 0.088, 0.168, 0.56, Math.PI);
        const goggleFrameGeo = createCurvedArcGeo(ThreeMod, geoBucket, 0.156, 0.040, 0.122, 0.98, Math.PI);
        const goggleLensGeo = createCurvedArcGeo(ThreeMod, geoBucket, 0.140, 0.028, 0.127, 0.92, Math.PI);
        const kneePadGeo = createCurvedArcGeo(ThreeMod, geoBucket, 0.082, 0.086, 0.068, 1.45, Math.PI);

        const bootUpperGeo = createSolidBootUpperGeo(ThreeMod, geoBucket);
        const bootSoleGeo = createBootSoleGeo(ThreeMod, geoBucket, 1.0, 0.014);
        const bootOutsoleGeo = createBootSoleGeo(ThreeMod, geoBucket, 1.05, 0.014);

        geoBucket.push(
            torsoGeo, plateCarrierGeo,
            upperArmGeo, forearmGeo, thighGeo, shinGeo,
            pouchMagGeo, pouchAdminGeo, goggleFrameGeo, goggleLensGeo, kneePadGeo,
            bootUpperGeo, bootSoleGeo, bootOutsoleGeo
        );

        return {
            torsoGeo, plateCarrierGeo,
            upperArmGeo, forearmGeo, thighGeo, shinGeo,
            pouchMagGeo, pouchAdminGeo, goggleFrameGeo, goggleLensGeo, kneePadGeo,
            bootUpperGeo, bootSoleGeo, bootOutsoleGeo
        };
    }

    function buildCombatBoot(THREE, legPivot, g, m) {
        const bootRoot = new THREE.Group();
        bootRoot.position.set(0, -0.68, 0);

        const outsole = new THREE.Mesh(g.bootOutsoleGeo, m.bootSole);
        outsole.position.set(0, -0.052, 0);
        outsole.castShadow = true;
        outsole.receiveShadow = true;
        bootRoot.add(outsole);

        const midsole = new THREE.Mesh(g.bootSoleGeo, m.bootUpper);
        midsole.position.set(0, -0.038, 0);
        midsole.castShadow = true;
        bootRoot.add(midsole);

        const upper = new THREE.Mesh(g.bootUpperGeo, m.bootUpper);
        upper.position.set(0, -0.008, 0);
        upper.castShadow = true;
        upper.receiveShadow = true;
        bootRoot.add(upper);

        const toeCap = new THREE.Mesh(
            new THREE.SphereGeometry(0.050, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
            m.bootToe
        );
        toeCap.scale.set(1.0, 0.65, 1.15);
        toeCap.position.set(0, -0.008, -0.145);
        bootRoot.add(toeCap);

        const tongue = new THREE.Mesh(
            new THREE.BoxGeometry(0.052, 0.058, 0.014),
            m.bootToe
        );
        tongue.position.set(0, 0.030, -0.072);
        tongue.rotation.x = 0.25;
        bootRoot.add(tongue);

        for (let i = 0; i < 3; i++) {
            const lace = new THREE.Mesh(
                new THREE.BoxGeometry(0.046, 0.006, 0.010),
                m.bootLace
            );
            lace.position.set(0, 0.014 + i * 0.013, -0.115 + i * 0.014);
            lace.rotation.x = 0.22;
            bootRoot.add(lace);
        }

        legPivot.add(bootRoot);
        return bootRoot;
    }

    function buildGlovedHand(THREE, parentGroup, sideSign, m) {
        const handGroup = new THREE.Group();
        parentGroup.add(handGroup);

        const palm = new THREE.Mesh(
            new THREE.BoxGeometry(0.068, 0.030, 0.078),
            m.gloveMatte
        );
        palm.position.set(0, -0.010, -0.036);
        palm.castShadow = true;
        handGroup.add(palm);

        const pad = new THREE.Mesh(
            new THREE.BoxGeometry(0.060, 0.008, 0.050),
            m.glovePad
        );
        pad.position.set(0, 0.006, -0.040);
        handGroup.add(pad);

        for (let i = 0; i < 4; i++) {
            const finger = new THREE.Mesh(
                new THREE.BoxGeometry(0.013, 0.013, 0.036),
                m.gloveMatte
            );
            finger.position.set((-1.5 + i) * 0.015, -0.016, -0.082);
            finger.rotation.x = 0.55;
            handGroup.add(finger);
        }

        const thumb = new THREE.Mesh(
            new THREE.BoxGeometry(0.015, 0.015, 0.034),
            m.glovePad
        );
        thumb.position.set(sideSign * 0.034, -0.012, -0.036);
        thumb.rotation.set(0.3, sideSign * -0.45, sideSign * 0.2);
        handGroup.add(thumb);

        return handGroup;
    }

    function buildEnemyRifle(THREE, m) {
        const rifle = new THREE.Group();

        const receiver = new THREE.Mesh(
            new THREE.BoxGeometry(0.042, 0.046, 0.22),
            m.gunMetal
        );
        receiver.position.set(0, 0.006, -0.04);
        receiver.castShadow = true;
        rifle.add(receiver);

        const grip = new THREE.Mesh(
            new THREE.BoxGeometry(0.030, 0.080, 0.038),
            m.gunMetal
        );
        grip.position.set(0, -0.064, -0.005);
        grip.rotation.x = 0.22;
        rifle.add(grip);

        const handguard = new THREE.Mesh(
            new THREE.BoxGeometry(0.044, 0.042, 0.28),
            m.gunTan
        );
        handguard.position.set(0, 0.010, -0.29);
        handguard.castShadow = true;
        rifle.add(handguard);

        const barrel = new THREE.Mesh(
            new THREE.CylinderGeometry(0.009, 0.011, 0.14, 12).rotateX(Math.PI / 2),
            m.gunBarrel
        );
        barrel.position.set(0, 0.012, -0.49);
        rifle.add(barrel);

        const stock = new THREE.Mesh(
            new THREE.BoxGeometry(0.038, 0.092, 0.18),
            m.gunTan
        );
        stock.position.set(0, -0.012, 0.15);
        rifle.add(stock);

        const mag = new THREE.Mesh(
            new THREE.BoxGeometry(0.032, 0.125, 0.060),
            m.gunMetal
        );
        mag.position.set(0, -0.088, -0.075);
        mag.rotation.x = 0.14;
        rifle.add(mag);

        return rifle;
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

            // --- 1. 實心軍裝軀幹 + 貼身戰術背心 + MOLLE 彈匣袋與腰封 ---
            this.torsoMesh = new THREE.Mesh(g.torsoGeo, m.uniform);
            this.torsoMesh.position.set(0, 1.14, 0);
            this.torsoMesh.castShadow = true;
            this.torsoMesh.receiveShadow = true;
            this.bodyPivot.add(this.torsoMesh);

            const plateCarrier = new THREE.Mesh(g.plateCarrierGeo, m.vestOlive);
            plateCarrier.position.set(0, 1.16, 0);
            plateCarrier.castShadow = true;
            plateCarrier.receiveShadow = true;
            this.bodyPivot.add(plateCarrier);

            // 頸部巴拉克拉瓦頭套護領
            const neckMesh = new THREE.Mesh(
                new THREE.CylinderGeometry(0.068, 0.084, 0.11, 16),
                m.balaclava
            );
            neckMesh.position.set(0, 1.43, 0.004);
            this.bodyPivot.add(neckMesh);

            // 胸前行政袋
            const adminPouch = new THREE.Mesh(g.pouchAdminGeo, m.vestCoyote);
            adminPouch.position.set(0, 1.275, 0);
            adminPouch.castShadow = true;
            this.bodyPivot.add(adminPouch);

            // 胸前三聯彈匣袋
            const magOffsets = [-0.095, 0, 0.095];
            for (let i = 0; i < magOffsets.length; i++) {
                const mag = new THREE.Mesh(
                    g.pouchMagGeo,
                    i === 1 ? m.vestCharcoal : m.vestCoyote
                );
                mag.position.set(0, 1.125, 0);
                mag.rotation.y = magOffsets[i];
                mag.castShadow = true;
                this.bodyPivot.add(mag);
            }

            // 背心肩帶與扣具
            for (const side of [-1, 1]) {
                const shoulderStrap = new THREE.Mesh(
                    new THREE.BoxGeometry(0.056, 0.018, 0.28),
                    m.vestCoyote
                );
                shoulderStrap.position.set(side * 0.102, 1.355, 0);
                this.bodyPivot.add(shoulderStrap);

                const buckle = new THREE.Mesh(
                    new THREE.BoxGeometry(0.058, 0.020, 0.030),
                    m.webbingTan
                );
                buckle.position.set(side * 0.102, 1.352, -0.095);
                this.bodyPivot.add(buckle);

                // 側腰封副包
                const sidePouch = new THREE.Mesh(
                    new THREE.BoxGeometry(0.036, 0.088, 0.072),
                    m.vestCharcoal
                );
                sidePouch.position.set(side * 0.195, 1.13, -0.015);
                this.bodyPivot.add(sidePouch);
            }

            // 後背雜物包
            const backPack = new THREE.Mesh(
                new THREE.BoxGeometry(0.18, 0.15, 0.048),
                m.vestCharcoal
            );
            backPack.position.set(0, 1.20, 0.172);
            backPack.castShadow = true;
            this.bodyPivot.add(backPack);

            // 環繞腰帶與扣環
            const belt = new THREE.Mesh(
                new THREE.CylinderGeometry(0.184, 0.180, 0.056, 24),
                m.vestCharcoal
            );
            belt.scale.set(1.04, 1.0, 0.80);
            belt.position.set(0, 0.86, 0);
            this.bodyPivot.add(belt);

            const beltBuckle = new THREE.Mesh(
                new THREE.BoxGeometry(0.050, 0.042, 0.014),
                m.railMatte
            );
            beltBuckle.position.set(0, 0.86, -0.150);
            this.bodyPivot.add(beltBuckle);

            // --- 2. 頭部、上移頭盔、外露戰術護目鏡與額前雙筒夜視儀 ---
            this.headGroup = new THREE.Group();
            this.headGroup.position.set(0, SOLDIER_SPECS.headCenterY, 0);
            this.bodyPivot.add(this.headGroup);

            const headGeo = new THREE.SphereGeometry(0.122, 22, 18);
            headGeo.scale(0.92, 1.08, 1.02);
            this.headMesh = new THREE.Mesh(headGeo, m.balaclava);
            this.headMesh.position.set(0, 0, 0);
            this.headMesh.castShadow = true;
            this.headGroup.add(this.headMesh);

            // 戰術護目鏡（清楚露在眼眶前方，不被頭盔蓋住）
            const goggleFrame = new THREE.Mesh(g.goggleFrameGeo, m.goggleFrame);
            goggleFrame.position.set(0, 0.016, -0.005);
            this.headGroup.add(goggleFrame);

            const goggleLens = new THREE.Mesh(g.goggleLensGeo, m.goggleLens);
            goggleLens.position.set(0, 0.016, -0.005);
            this.headGroup.add(goggleLens);

            // 護目鏡頭帶繞過頭盔側後
            const goggleStrap = new THREE.Mesh(
                new THREE.CylinderGeometry(0.126, 0.126, 0.022, 20, 1, true),
                m.webbingTan
            );
            goggleStrap.scale.set(0.95, 1.0, 1.04);
            goggleStrap.position.set(0, 0.016, 0.004);
            this.headGroup.add(goggleStrap);

            // 頭盔本體（位置偏高，保護額頭與頭頂，留出護目鏡與口鼻面罩）
            const helmetGeo = new THREE.SphereGeometry(0.136, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.56);
            helmetGeo.scale(0.98, 1.02, 1.08);
            const helmetMesh = new THREE.Mesh(helmetGeo, m.helmetOlive);
            helmetMesh.position.set(0, 0.042, 0.006);
            helmetMesh.castShadow = true;
            this.headGroup.add(helmetMesh);

            const helmetRim = new THREE.Mesh(
                new THREE.TorusGeometry(0.132, 0.007, 8, 24).rotateX(Math.PI / 2),
                m.helmetEdge
            );
            helmetRim.scale.set(0.98, 1.08, 1.0);
            helmetRim.position.set(0, 0.040, 0.006);
            this.headGroup.add(helmetRim);

            // 額頭夜視儀底座（L4G24）與雙筒夜視儀
            const nvgShroud = new THREE.Mesh(
                new THREE.BoxGeometry(0.052, 0.036, 0.024),
                m.railMatte
            );
            nvgShroud.position.set(0, 0.082, -0.136);
            nvgShroud.rotation.x = -0.15;
            this.headGroup.add(nvgShroud);

            this.nvgPivot = new THREE.Group();
            this.nvgPivot.position.set(0, 0.096, -0.144);
            this.nvgPivot.rotation.x = -0.68;
            this.headGroup.add(this.nvgPivot);

            const bridge = new THREE.Mesh(
                new THREE.BoxGeometry(0.082, 0.018, 0.028),
                m.nvgBody
            );
            this.nvgPivot.add(bridge);

            for (const side of [-1, 1]) {
                const tube = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.018, 0.020, 0.068, 14).rotateX(Math.PI / 2),
                    m.nvgBody
                );
                tube.position.set(side * 0.028, -0.003, -0.038);
                this.nvgPivot.add(tube);

                const lens = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.015, 0.015, 0.008, 14).rotateX(Math.PI / 2),
                    m.nvgLens
                );
                lens.position.set(side * 0.028, -0.003, -0.073);
                this.nvgPivot.add(lens);

                // 側導軌與耳機罩
                const sideRail = new THREE.Mesh(
                    new THREE.BoxGeometry(0.014, 0.022, 0.11),
                    m.railMatte
                );
                sideRail.position.set(side * 0.134, 0.056, -0.006);
                this.headGroup.add(sideRail);

                const earCup = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.038, 0.038, 0.020, 14).rotateZ(Math.PI / 2),
                    m.helmetEdge
                );
                earCup.position.set(side * 0.124, -0.006, 0.008);
                this.headGroup.add(earCup);
            }

            // 頭盔後電池包與細線
            const rearBatt = new THREE.Mesh(
                new THREE.BoxGeometry(0.072, 0.044, 0.024),
                m.railMatte
            );
            rearBatt.position.set(0, 0.085, 0.146);
            this.headGroup.add(rearBatt);

            const wireCurve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(0.032, 0.085, 0.146),
                new THREE.Vector3(0.124, 0.072, 0.040),
                new THREE.Vector3(0.026, 0.096, -0.144)
            ]);
            const wireMesh = new THREE.Mesh(
                new THREE.TubeGeometry(wireCurve, 14, 0.003, 6, false),
                m.wire
            );
            this.headGroup.add(wireMesh);

            // --- 3. 雙臂、護肘、手套與步槍持握（全部接實） ---
            this.weaponHoldGroup = new THREE.Group();
            this.weaponHoldGroup.position.set(0.05, 1.21, -0.12);
            this.weaponHoldGroup.rotation.set(0, -0.08, 0);
            this.bodyPivot.add(this.weaponHoldGroup);

            const rifle = buildEnemyRifle(THREE, m);
            this.weaponHoldGroup.add(rifle);

            // 右臂（扣握把）
            this.rightArmPivot = new THREE.Group();
            this.rightArmPivot.position.set(0.205, 1.32, 0);
            this.bodyPivot.add(this.rightArmPivot);

            const rUpper = new THREE.Mesh(g.upperArmGeo, m.uniformDark);
            rUpper.rotation.set(-0.48, 0.08, -0.12);
            rUpper.castShadow = true;
            this.rightArmPivot.add(rUpper);

            const rElbow = new THREE.Mesh(
                new THREE.BoxGeometry(0.058, 0.052, 0.058),
                m.vestCoyote
            );
            rElbow.position.set(0.022, -0.20, -0.105);
            this.rightArmPivot.add(rElbow);

            const rForearm = new THREE.Mesh(g.forearmGeo, m.uniformDark);
            rForearm.position.set(0.022, -0.20, -0.105);
            rForearm.rotation.set(-1.18, 0.12, -0.18);
            rForearm.castShadow = true;
            this.rightArmPivot.add(rForearm);

            const rHand = buildGlovedHand(THREE, this.rightArmPivot, 1, m);
            rHand.position.set(0.055, -0.135, -0.145);
            this.rightArmPivot.add(rHand);

            // 左臂（扶前護木）
            this.leftArmPivot = new THREE.Group();
            this.leftArmPivot.position.set(-0.205, 1.32, 0);
            this.bodyPivot.add(this.leftArmPivot);

            const lUpper = new THREE.Mesh(g.upperArmGeo, m.uniformDark);
            lUpper.rotation.set(-0.56, -0.12, 0.16);
            lUpper.castShadow = true;
            this.leftArmPivot.add(lUpper);

            const lElbow = new THREE.Mesh(
                new THREE.BoxGeometry(0.058, 0.052, 0.058),
                m.vestCoyote
            );
            lElbow.position.set(-0.032, -0.19, -0.122);
            this.leftArmPivot.add(lElbow);

            const lForearm = new THREE.Mesh(g.forearmGeo, m.uniformDark);
            lForearm.position.set(-0.032, -0.19, -0.122);
            lForearm.rotation.set(-1.26, -0.24, 0.24);
            lForearm.castShadow = true;
            this.leftArmPivot.add(lForearm);

            const lHand = buildGlovedHand(THREE, this.leftArmPivot, -1, m);
            lHand.position.set(0.155, -0.125, -0.34);
            this.leftArmPivot.add(lHand);

            // --- 4. 雙腿、護膝、腿掛槍套與厚底作戰靴 ---
            this.leftLegPivot = new THREE.Group();
            this.leftLegPivot.position.set(-0.105, 0.84, 0);

            const lThigh = new THREE.Mesh(g.thighGeo, m.uniform);
            lThigh.castShadow = true;
            this.leftLegPivot.add(lThigh);

            const lKnee = new THREE.Mesh(g.kneePadGeo, m.vestCoyote);
            lKnee.position.set(0, -0.355, -0.006);
            this.leftLegPivot.add(lKnee);

            const lShin = new THREE.Mesh(g.shinGeo, m.uniform);
            lShin.position.set(0, -0.36, 0);
            lShin.castShadow = true;
            this.leftLegPivot.add(lShin);

            buildCombatBoot(THREE, this.leftLegPivot, g, m);
            this.bodyPivot.add(this.leftLegPivot);

            this.rightLegPivot = new THREE.Group();
            this.rightLegPivot.position.set(0.105, 0.84, 0);

            const rThigh = new THREE.Mesh(g.thighGeo, m.uniform);
            rThigh.castShadow = true;
            this.rightLegPivot.add(rThigh);

            const holster = new THREE.Mesh(
                new THREE.BoxGeometry(0.036, 0.115, 0.068),
                m.vestCharcoal
            );
            holster.position.set(0.088, -0.175, -0.006);
            holster.castShadow = true;
            this.rightLegPivot.add(holster);

            const rKnee = new THREE.Mesh(g.kneePadGeo, m.vestCoyote);
            rKnee.position.set(0, -0.355, -0.006);
            this.rightLegPivot.add(rKnee);

            const rShin = new THREE.Mesh(g.shinGeo, m.uniform);
            rShin.position.set(0, -0.36, 0);
            rShin.castShadow = true;
            this.rightLegPivot.add(rShin);

            buildCombatBoot(THREE, this.rightLegPivot, g, m);
            this.bodyPivot.add(this.rightLegPivot);

            this._flashTargets = [
                { mesh: this.torsoMesh, origMat: m.uniform },
                { mesh: plateCarrier, origMat: m.vestOlive },
                { mesh: this.headMesh, origMat: m.balaclava },
                { mesh: helmetMesh, origMat: m.helmetOlive },
                { mesh: lThigh, origMat: m.uniform },
                { mesh: rThigh, origMat: m.uniform }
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
            if (typeof yaw === 'number') this.yaw = yaw;
            if (typeof isCrouching === 'boolean') this.isCrouching = isCrouching;
            if (typeof isPeeking === 'boolean') this.isPeeking = isPeeking;
            if (typeof peekSide === 'number' && peekSide !== 0) {
                this.peekSide = peekSide > 0 ? 1 : -1;
            }
            if (typeof nvgDeployed === 'boolean') this.nvgDeployed = nvgDeployed;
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
                this.bodyPivot.rotation.x = -Math.min(Math.PI * 0.5, this._deathTimer * 6.5);
                if (this._deathTimer > 1.4) {
                    this.rootGroup.visible = false;
                }
                return;
            }

            this.rootGroup.visible = true;
            this.rootGroup.position.set(this.position.x, this.position.y, this.position.z);
            this.rootGroup.rotation.y = this.yaw;

            const targetY = this.isCrouching ? -0.26 : 0;
            this.bodyPivot.position.y = lerpNum(this.bodyPivot.position.y, targetY, 1 - Math.exp(-12 * dt));
            this.bodyPivot.rotation.x = 0;

            const peekTarget = this.isPeeking ? 1.0 : 0.0;
            this._peekBlend = lerpNum(this._peekBlend, peekTarget, 1 - Math.exp(-14 * dt));
            const pDir = this.peekSide >= 0 ? 1 : -1;
            this.bodyPivot.position.x = pDir * 0.11 * this._peekBlend;
            this.bodyPivot.rotation.z = -pDir * 0.16 * this._peekBlend;

            const nvgTarget = this.nvgDeployed ? 1.0 : 0.0;
            this._nvgBlend = lerpNum(this._nvgBlend, nvgTarget, 1 - Math.exp(-12 * dt));
            if (this.nvgPivot) {
                this.nvgPivot.rotation.x = lerpNum(-0.68, 0.05, this._nvgBlend);
            }

            const spd = typeof moveSpeed === 'number' ? moveSpeed : 0;
            if (spd > 0.25) {
                this._walkPhase += (5.2 + spd * 1.2) * dt;
                const swing = Math.sin(this._walkPhase) * clampNum(spd * 0.08, 0.05, 0.26);
                this.leftLegPivot.rotation.x = swing;
                this.rightLegPivot.rotation.x = -swing;
            } else {
                const rest = Math.exp(-10 * dt);
                this.leftLegPivot.rotation.x *= rest;
                this.rightLegPivot.rotation.x *= rest;
            }
        }

        getHitVolumes() {
            const crouchOffset = this.isCrouching ? -0.26 : 0;
            const peekX = this.position.x + (this.peekSide >= 0 ? 1 : -1) * 0.11 * this._peekBlend;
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
                    maxY: this.position.y + 1.46 + crouchOffset,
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
                    if (typeof rec.yaw === 'number') ent.yaw = rec.yaw;
                    if (typeof rec.isCrouching === 'boolean') ent.isCrouching = rec.isCrouching;
                    if (typeof rec.isPeeking === 'boolean') {
                        ent.isPeeking = rec.isPeeking;
                    } else if (typeof rec.peek === 'boolean') {
                        ent.isPeeking = rec.peek;
                    }
                    if (typeof rec.peekSide === 'number' && rec.peekSide !== 0) {
                        ent.peekSide = rec.peekSide > 0 ? 1 : -1;
                    }
                    if (typeof rec.nvgDeployed === 'boolean') ent.nvgDeployed = rec.nvgDeployed;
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
