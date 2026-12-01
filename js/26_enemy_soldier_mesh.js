/**
 * ============================================================================
 * 26_enemy_soldier_mesh.js
 * 特勤敵軍高精度立體建模重做版：
 * - 貼身環繞戰術背心（胸板、背板、側腰封、MOLLE 格紋、行政袋、彈匣與扣具）
 * - 貼合肩袖線條的立體肩甲與臂章（無突兀大球）
 * - 環繞腰帶與弧形貼合腰掛／腿掛槍套
 * - FMA 戰術頭盔（弧形側導軌、戰術電筒、耳機與線材、後置電池包、立體護目鏡與雙筒夜視儀）
 * - 厚實立體分件作戰靴（厚底齒紋、鞋頭包膠、立體鞋面、鞋帶與鞋舌）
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
        totalHeight: 1.92,
        headCenterY: 1.64,
        headRadius: 0.19,
        torsoCenterY: 1.18,
        torsoHalfHeight: 0.37,
        palette: Object.freeze({
            vestOlive: 0x485238,
            vestCoyote: 0x6e5d40,
            vestCharcoal: 0x2a2926,
            webbingTan: 0x857250,
            uniformDark: 0x1e1d1b,
            uniformCharcoal: 0x292724,
            balaclava: 0x141312,
            helmetOlive: 0x3b422e,
            helmetCoyote: 0x69583c,
            railMatte: 0x191b1e,
            nvgBody: 0x202226,
            nvgMetal: 0x383c44,
            nvgLens: 0x1a5c4c,
            goggleFrame: 0x262420,
            goggleAmber: 0xd48e1c,
            gloveMatte: 0x1b1a18,
            glovePad: 0x4a4030,
            bootUpper: 0x24211c,
            bootToeCap: 0x322d25,
            bootMidsole: 0x1c1a17,
            bootSole: 0x11100e,
            bootLace: 0x9c8b6e,
            wireMat: 0x141517,
            torchGlow: 0xfff0b8,
            gunMetal: 0x1e2024,
            gunRailTan: 0xa88450,
            gunBarrel: 0x2f343c,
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
        const oct = octaves || 3;
        for (let i = 0; i < oct; i++) {
            sum += amp * valueNoise2D(x * freq, y * freq, seed + i * 97);
            norm += amp;
            amp *= 0.5;
            freq *= 2.03;
        }
        return sum / Math.max(1e-5, norm);
    }

    // 建立細緻戰術布料／MOLLE 織帶／皮革凹凸貼圖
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
            [44, 42, 38],
            [60, 56, 48],
            [78, 72, 56],
            [34, 32, 29]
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

                const nVal = fbm2D(nx * 5.0, ny * 5.0, seed, 3);
                const cIdx = Math.min(colors.length - 1, Math.floor(nVal * colors.length));
                const base = colors[cIdx];

                const ripstop = ((x % 8 === 0 || y % 8 === 0) ? 0.09 : 0)
                    + (((x + y) % 4 === 0) ? 0.04 : -0.02);
                const molle = molleStripe
                    ? (Math.sin(ny * Math.PI * 16.0) * 0.24 + (x % 16 === 0 ? -0.14 : 0.04))
                    : (Math.sin(ny * Math.PI * 12.0 + nVal * 3.0) * 0.14);
                const grain = (hash2D(x, y, seed + 53) - 0.5) * 0.10;

                const h = clampNum(0.5 + ripstop + molle + grain, 0, 1);
                heights[idx] = h;

                const delta = (h - 0.5) * 28;
                const o = idx * 4;
                cImg.data[o] = clampNum(base[0] + delta, 14, 220);
                cImg.data[o + 1] = clampNum(base[1] + delta * 0.96, 14, 215);
                cImg.data[o + 2] = clampNum(base[2] + delta * 0.90, 12, 200);
                cImg.data[o + 3] = 255;

                const rCenter = typeof cfg.roughness === 'number' ? cfg.roughness : 0.72;
                const rVal = clampNum((rCenter - (h - 0.5) * 0.22) * 255, 50, 245);
                rImg.data[o] = rVal;
                rImg.data[o + 1] = rVal;
                rImg.data[o + 2] = rVal;
                rImg.data[o + 3] = 255;
            }
        }

        const nImg = nCtx.createImageData(size, size);
        const nStr = typeof cfg.normalStrength === 'number' ? cfg.normalStrength : 3.8;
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
                [36, 34, 31],
                [48, 45, 40],
                [58, 54, 46],
                [28, 26, 24]
            ],
            roughness: 0.84,
            normalStrength: 3.6,
            repeatX: 2,
            repeatY: 3
        });

        const molleTex = buildTacticalPBRTextures(ThreeMod, texBucket, {
            seed: 6211,
            molleStripe: true,
            colors: [
                [68, 74, 52],
                [86, 80, 58],
                [56, 62, 43],
                [98, 84, 58]
            ],
            roughness: 0.68,
            normalStrength: 4.4,
            repeatX: 3,
            repeatY: 3
        });

        const leatherTex = buildTacticalPBRTextures(ThreeMod, texBucket, {
            seed: 7349,
            colors: [
                [36, 32, 27],
                [48, 43, 37],
                [30, 27, 23],
                [56, 50, 42]
            ],
            roughness: 0.56,
            normalStrength: 3.2,
            repeatX: 2,
            repeatY: 2
        });

        const uniformMat = new ThreeMod.MeshStandardMaterial({
            map: clothTex.map,
            normalMap: clothTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.2, 1.2),
            roughnessMap: clothTex.roughnessMap,
            color: p.uniformDark,
            roughness: 0.85,
            metalness: 0.06
        });

        const sleeveMat = new ThreeMod.MeshStandardMaterial({
            map: clothTex.map,
            normalMap: clothTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.25, 1.25),
            roughnessMap: clothTex.roughnessMap,
            color: p.uniformCharcoal,
            roughness: 0.82,
            metalness: 0.08
        });

        const balaclavaMat = new ThreeMod.MeshStandardMaterial({
            map: clothTex.map,
            color: p.balaclava,
            roughness: 0.9,
            metalness: 0.04
        });

        const vestOliveMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            normalMap: molleTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.4, 1.4),
            roughnessMap: molleTex.roughnessMap,
            color: p.vestOlive,
            roughness: 0.72,
            metalness: 0.16
        });

        const vestCoyoteMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            normalMap: molleTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.3, 1.3),
            color: p.vestCoyote,
            roughness: 0.68,
            metalness: 0.2
        });

        const vestCharcoalMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            normalMap: molleTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.35, 1.35),
            color: p.vestCharcoal,
            roughness: 0.7,
            metalness: 0.22
        });

        const webbingTanMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            color: p.webbingTan,
            roughness: 0.58,
            metalness: 0.26
        });

        const helmetOliveMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            normalMap: molleTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.1, 1.1),
            color: p.helmetOlive,
            roughness: 0.46,
            metalness: 0.42
        });

        const helmetCoyoteMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            color: p.helmetCoyote,
            roughness: 0.52,
            metalness: 0.34
        });

        const railMatteMat = new ThreeMod.MeshStandardMaterial({
            color: p.railMatte,
            roughness: 0.34,
            metalness: 0.82
        });

        const nvgBodyMat = new ThreeMod.MeshStandardMaterial({
            color: p.nvgBody,
            roughness: 0.32,
            metalness: 0.84
        });

        const nvgMetalMat = new ThreeMod.MeshStandardMaterial({
            color: p.nvgMetal,
            roughness: 0.26,
            metalness: 0.9
        });

        const nvgLensMat = new ThreeMod.MeshPhysicalMaterial({
            color: p.nvgLens,
            emissive: 0x0c382c,
            emissiveIntensity: 0.45,
            roughness: 0.08,
            metalness: 0.9,
            clearcoat: 0.95
        });

        const goggleFrameMat = new ThreeMod.MeshStandardMaterial({
            color: p.goggleFrame,
            roughness: 0.5,
            metalness: 0.32
        });

        const goggleAmberMat = new ThreeMod.MeshPhysicalMaterial({
            color: p.goggleAmber,
            roughness: 0.14,
            metalness: 0.72,
            clearcoat: 0.9,
            clearcoatRoughness: 0.08
        });

        const gloveMatteMat = new ThreeMod.MeshStandardMaterial({
            map: leatherTex.map,
            normalMap: leatherTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.1, 1.1),
            color: p.gloveMatte,
            roughness: 0.64,
            metalness: 0.16
        });

        const glovePadMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            color: p.glovePad,
            roughness: 0.54,
            metalness: 0.28
        });

        const bootUpperMat = new ThreeMod.MeshStandardMaterial({
            map: leatherTex.map,
            normalMap: leatherTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.35, 1.35),
            color: p.bootUpper,
            roughness: 0.58,
            metalness: 0.18
        });

        const bootToeCapMat = new ThreeMod.MeshStandardMaterial({
            map: leatherTex.map,
            normalMap: leatherTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.25, 1.25),
            color: p.bootToeCap,
            roughness: 0.48,
            metalness: 0.26
        });

        const bootMidsoleMat = new ThreeMod.MeshStandardMaterial({
            map: leatherTex.map,
            color: p.bootMidsole,
            roughness: 0.74,
            metalness: 0.16
        });

        const bootSoleMat = new ThreeMod.MeshStandardMaterial({
            map: leatherTex.map,
            color: p.bootSole,
            roughness: 0.88,
            metalness: 0.12
        });

        const bootLaceMat = new ThreeMod.MeshStandardMaterial({
            color: p.bootLace,
            roughness: 0.7,
            metalness: 0.1
        });

        const wireMat = new ThreeMod.MeshStandardMaterial({
            color: p.wireMat,
            roughness: 0.46,
            metalness: 0.25
        });

        const torchGlowMat = new ThreeMod.MeshBasicMaterial({
            color: p.torchGlow
        });

        const gunMetalMat = new ThreeMod.MeshStandardMaterial({
            color: p.gunMetal,
            roughness: 0.32,
            metalness: 0.88
        });

        const gunRailTanMat = new ThreeMod.MeshStandardMaterial({
            map: molleTex.map,
            color: p.gunRailTan,
            roughness: 0.4,
            metalness: 0.65
        });

        const gunBarrelMat = new ThreeMod.MeshStandardMaterial({
            color: p.gunBarrel,
            roughness: 0.24,
            metalness: 0.92
        });

        const hitFlashMat = new ThreeMod.MeshBasicMaterial({ color: p.hitFlash });

        matBucket.push(
            uniformMat, sleeveMat, balaclavaMat,
            vestOliveMat, vestCoyoteMat, vestCharcoalMat, webbingTanMat,
            helmetOliveMat, helmetCoyoteMat, railMatteMat,
            nvgBodyMat, nvgMetalMat, nvgLensMat,
            goggleFrameMat, goggleAmberMat,
            gloveMatteMat, glovePadMat,
            bootUpperMat, bootToeCapMat, bootMidsoleMat, bootSoleMat, bootLaceMat,
            wireMat, torchGlowMat,
            gunMetalMat, gunRailTanMat, gunBarrelMat, hitFlashMat
        );

        return {
            uniform: uniformMat,
            sleeve: sleeveMat,
            balaclava: balaclavaMat,
            vestOlive: vestOliveMat,
            vestCoyote: vestCoyoteMat,
            vestCharcoal: vestCharcoalMat,
            webbingTan: webbingTanMat,
            helmetOlive: helmetOliveMat,
            helmetCoyote: helmetCoyoteMat,
            railMatte: railMatteMat,
            nvgBody: nvgBodyMat,
            nvgMetal: nvgMetalMat,
            nvgLens: nvgLensMat,
            goggleFrame: goggleFrameMat,
            goggleAmber: goggleAmberMat,
            gloveMatte: gloveMatteMat,
            glovePad: glovePadMat,
            bootUpper: bootUpperMat,
            bootToeCap: bootToeCapMat,
            bootMidsole: bootMidsoleMat,
            bootSole: bootSoleMat,
            bootLace: bootLaceMat,
            wire: wireMat,
            torchGlow: torchGlowMat,
            gunMetal: gunMetalMat,
            gunRailTan: gunRailTanMat,
            gunBarrel: gunBarrelMat,
            hitFlash: hitFlashMat
        };
    }

    // 貼身環繞式戰術背心（前後胸背防彈板＋左右側腰封一體成形）
    function createContouredPlateCarrierGeo(ThreeMod, geoBucket) {
        const nu = 26;
        const nv = 48;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const y = lerpNum(-0.22, 0.22, t);
            const topNeckCut = t > 0.80 ? lerpNum(1.0, 0.64, (t - 0.80) / 0.20) : 1.0;
            const waistFit = 1.0 - 0.06 * Math.exp(-Math.pow((t - 0.22) / 0.16, 2));

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th); // 左右
                const sinT = Math.sin(th); // sinT < 0 前胸，sinT > 0 後背

                const plateEnvelope = Math.sin(clampNum((t - 0.06) / 0.88, 0, 1) * Math.PI);
                const frontPlate = sinT < -0.15 ? Math.pow(-sinT, 1.3) * 0.022 * plateEnvelope : 0;
                const backPlate = sinT > 0.15 ? Math.pow(sinT, 1.3) * 0.020 * plateEnvelope : 0;

                const rx = 0.204 * topNeckCut * waistFit * cosT;
                const rz = (0.154 * topNeckCut * waistFit + frontPlate + backPlate) * sinT;

                const vIdx = i * nv + j;
                positions[vIdx * 3] = rx;
                positions[vIdx * 3 + 1] = y;
                positions[vIdx * 3 + 2] = rz;

                uvs[vIdx * 2] = j / nv;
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

    // 貼合腰部與彈匣袋曲率的弧形腰掛包幾何
    function createCurvedPouchGeo(ThreeMod, geoBucket, width, height, depth, curveBend) {
        const shape = new ThreeMod.Shape();
        const hw = width * 0.5;
        const hh = height * 0.5;
        const r = Math.min(hw * 0.28, hh * 0.16, 0.012);

        shape.moveTo(-hw + r, -hh);
        shape.lineTo(hw - r, -hh);
        shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
        shape.lineTo(hw, hh - r);
        shape.quadraticCurveTo(hw, hh, hw - r, hh);
        shape.lineTo(-hw + r, hh);
        shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
        shape.lineTo(-hw, -hh + r);
        shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

        const geo = new ThreeMod.ExtrudeGeometry(shape, {
            depth: depth,
            bevelEnabled: true,
            bevelSegments: 2,
            steps: 1,
            bevelSize: 0.004,
            bevelThickness: 0.004
        });
        geo.center();

        const pos = geo.attributes.position;
        const bend = curveBend || 0.08;
        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            const z = pos.getZ(i);
            const nx = x / Math.max(0.01, hw);
            pos.setZ(i, z + nx * nx * bend);
        }
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    // 貼合肩部與袖口的弧形戰術肩甲（移除球體感，改為立體肩片）
    function createShoulderArmorShellGeo(ThreeMod, geoBucket, sideSign) {
        const sgn = sideSign >= 0 ? 1 : -1;
        const nu = 14;
        const nv = 18;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const v = i / (nu - 1);
            const y = lerpNum(0.028, -0.056, v);
            const r = lerpNum(0.058, 0.050, v);

            for (let j = 0; j < nv; j++) {
                const u = j / (nv - 1);
                const ang = lerpNum(-1.05, 1.05, u);
                const wave = 0.0018 * Math.sin(v * 18.0 + u * 5.0);

                const x = sgn * (0.012 + Math.cos(ang * 0.55) * (r + wave) * 0.55);
                const z = Math.sin(ang) * (r + wave) * 0.88;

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

    // 貼合頭盔側面的 FMA 弧形側導軌
    function createFmaRailArcGeo(ThreeMod, geoBucket, sideSign) {
        const sgn = sideSign >= 0 ? 1 : -1;
        const pts = [];
        for (let i = 0; i <= 14; i++) {
            const t = i / 14;
            const ang = lerpNum(-0.65, 0.62, t);
            const y = 0.030 + 0.012 * Math.sin(t * Math.PI);
            const x = sgn * (0.144 * Math.cos(ang * 0.32));
            const z = 0.010 + 0.148 * Math.sin(ang);
            pts.push(new ThreeMod.Vector3(x, y, z));
        }
        const curve = new ThreeMod.CatmullRomCurve3(pts);
        const geo = new ThreeMod.TubeGeometry(curve, 16, 0.010, 8, false);
        geo.scale(0.85, 1.3, 1.0);
        geoBucket.push(geo);
        return geo;
    }

    // 真正厚實、有腳背隆起、鞋頭包覆與腳踝鞋筒的立體作戰靴（解決夾腳拖／薄片感）
    function createThickCombatBootUpperGeo(ThreeMod, geoBucket) {
        const nu = 32;
        const nv = 36;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const s = i / (nu - 1); // 0 後跟 -> 1 腳尖
            const zCenter = lerpNum(0.072, -0.185, s);

            const heelFactor = Math.sin(clampNum(s / 0.24, 0, 1) * Math.PI * 0.5);
            const toeFactor = Math.cos(clampNum((s - 0.66) / 0.34, 0, 1) * Math.PI * 0.5);
            const waistFactor = 1.0 - 0.06 * Math.exp(-Math.pow((s - 0.44) / 0.14, 2));
            const halfW = 0.058 * (0.58 + 0.42 * heelFactor) * toeFactor * waistFactor;

            // 鞋筒高度從腳踝後側（+0.115）平滑降到前掌（+0.048），並讓腳背有飽滿厚度
            const topY = lerpNum(0.116, 0.048, smoothstepNum(0.14, 0.72, s))
                + 0.012 * Math.sin(clampNum((s - 0.32) / 0.62, 0, 1) * Math.PI);
            const botY = -0.026;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);

                const yMid = (topY + botY) * 0.5;
                const yHalf = Math.max(0.022, (topY - botY) * 0.5);

                // 腳背上方飽滿隆起，側面略有皮料皺褶
                const instepArch = sinT > 0 ? Math.pow(sinT, 1.15) * 0.016 * (1.0 - 0.35 * Math.abs(s - 0.52)) : 0;
                const crease = 0.0018 * Math.sin(s * 28.0 + cosT * 4.0);

                const x = (halfW + crease) * cosT;
                const y = yMid + sinT * yHalf + instepArch;
                const z = zCenter;

                const idx = i * nv + j;
                positions[idx * 3] = x;
                positions[idx * 3 + 1] = y;
                positions[idx * 3 + 2] = z;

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

        // 封閉腳尖與後跟端面，避免穿幫或薄片感
        const frontCenter = nu * nv;
        const backCenter = nu * nv + 1;
        const posArr = new Float32Array((nu * nv + 2) * 3);
        posArr.set(positions);

        posArr[frontCenter * 3] = 0;
        posArr[frontCenter * 3 + 1] = 0.012;
        posArr[frontCenter * 3 + 2] = -0.186;

        posArr[backCenter * 3] = 0;
        posArr[backCenter * 3 + 1] = 0.045;
        posArr[backCenter * 3 + 2] = 0.073;

        const uvArr = new Float32Array((nu * nv + 2) * 2);
        uvArr.set(uvs);

        for (let j = 0; j < nv; j++) {
            const jn = (j + 1) % nv;
            const fA = (nu - 1) * nv + j;
            const fB = (nu - 1) * nv + jn;
            indices.push(frontCenter, fA, fB);

            const bA = j;
            const bB = jn;
            indices.push(backCenter, bB, bA);
        }

        const geo = new ThreeMod.BufferGeometry();
        geo.setAttribute('position', new ThreeMod.BufferAttribute(posArr, 3));
        geo.setAttribute('uv', new ThreeMod.BufferAttribute(uvArr, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    // 立體厚底鞋底與中底輪廓
    function createThickBootSoleGeo(ThreeMod, geoBucket, scaleW, depthThick) {
        const shape = new ThreeMod.Shape();
        const w = 0.060 * (scaleW || 1.0);
        const zHeel = 0.070;
        const zWaist = -0.045;
        const zToe = -0.180;

        shape.moveTo(0, -zHeel - w * 0.85);
        shape.bezierCurveTo(w * 0.92, -zHeel - w * 0.85, w, -zHeel - w * 0.15, w * 0.88, -zWaist);
        shape.bezierCurveTo(w * 0.98, -lerpNum(zWaist, zToe, 0.55), w * 0.92, -zToe + w * 0.55, 0, -zToe + w * 0.95);
        shape.bezierCurveTo(-w * 0.92, -zToe + w * 0.55, -w * 0.98, -lerpNum(zWaist, zToe, 0.55), -w * 0.88, -zWaist);
        shape.bezierCurveTo(-w, -zHeel - w * 0.15, -w * 0.92, -zHeel - w * 0.85, 0, -zHeel - w * 0.85);

        const geo = new ThreeMod.ExtrudeGeometry(shape, {
            depth: depthThick || 0.016,
            bevelEnabled: true,
            bevelSegments: 2,
            steps: 1,
            bevelSize: 0.004,
            bevelThickness: 0.004,
            curveSegments: 20
        });
        geo.rotateX(-Math.PI / 2);
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    function createJointSleeveGeo(ThreeMod, geoBucket, radiusBase, length, seedOffset) {
        const nu = 16;
        const nv = 24;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];
        const sBase = 4100 + (seedOffset || 0) * 83;

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const y = (t - 0.5) * length;
            const r = radiusBase * (1.0 - 0.06 * Math.sin(t * Math.PI));

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);
                const fold = 0.0018 * Math.sin(t * 22.0 + th * 3.0)
                    + (fbm2D(cosT * 2.0 + 1.0, t * 4.0, sBase, 2) - 0.5) * 0.0025;

                const idx = i * nv + j;
                positions[idx * 3] = (r + fold) * cosT;
                positions[idx * 3 + 1] = y;
                positions[idx * 3 + 2] = (r * 0.92 + fold) * sinT;

                uvs[idx * 2] = 0.5 + 0.45 * cosT;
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

    function createTorsoGeo(ThreeMod, geoBucket) {
        const nu = 40;
        const nv = 44;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const yPos = (t - 0.5) * 0.64;

            const waistPinch = 1.0 - 0.09 * Math.exp(-Math.pow((t - 0.30) / 0.15, 2));
            const chestExpand = 1.0 + 0.16 * Math.exp(-Math.pow((t - 0.72) / 0.18, 2));
            const shoulderTaper = t > 0.84 ? lerpNum(1.0, 0.58, (t - 0.84) / 0.16) : 1.0;

            const rxBase = 0.198 * waistPinch * chestExpand * shoulderTaper;
            const rzBase = 0.146 * waistPinch * (1.0 + 0.14 * Math.sin(t * Math.PI)) * shoulderTaper;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);

                const crease = Math.exp(-Math.pow((t - 0.25) / 0.14, 2))
                    * (0.005 * Math.sin(th * 6.0 + t * 20.0));
                const noise = (fbm2D(cosT * 2.2 + 1.5, t * 4.8, 1201, 3) - 0.5) * 0.006;

                const idx = i * nv + j;
                positions[idx * 3] = (rxBase + crease + noise) * cosT;
                positions[idx * 3 + 1] = yPos;
                positions[idx * 3 + 2] = (rzBase + crease + noise) * sinT;

                uvs[idx * 2] = 0.5 + 0.45 * cosT;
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

    function createLimbGeo(ThreeMod, geoBucket, length, rStartW, rStartT, rEndW, rEndT, seedOffset) {
        const nu = 32;
        const nv = 30;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];
        const sBase = 2100 + (seedOffset || 0) * 113;

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const span = t * length;
            const belly = 1.0 + 0.06 * Math.sin(t * Math.PI);
            const rw = lerpNum(rStartW, rEndW, t) * belly;
            const rt = lerpNum(rStartT, rEndT, t) * belly;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);

                const fold = 0.003 * Math.sin(t * 26.0 + th * 3.0 + (seedOffset || 0))
                    + (fbm2D(cosT * 2.0 + 1.2, t * 5.5, sBase, 3) - 0.5) * 0.005;

                const idx = i * nv + j;
                positions[idx * 3] = (rw + fold) * cosT;
                positions[idx * 3 + 1] = -span;
                positions[idx * 3 + 2] = (rt + fold) * sinT;

                uvs[idx * 2] = 0.5 + 0.45 * cosT;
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

        const geo = new ThreeMod.BufferGeometry();
        geo.setAttribute('position', new ThreeMod.BufferAttribute(positions, 3));
        geo.setAttribute('uv', new ThreeMod.BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    function createCurvedPadGeo(ThreeMod, geoBucket, width, height, radius, arcAngle, startAngle) {
        const nu = 14;
        const nv = 20;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const v = i / (nu - 1);
            const y = (v - 0.5) * height;
            for (let j = 0; j < nv; j++) {
                const u = j / (nv - 1);
                const ang = startAngle + (u - 0.5) * arcAngle;
                const x = Math.sin(ang) * radius * (width / (radius * Math.max(0.2, arcAngle)));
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

    function createPalmGeo(ThreeMod, geoBucket) {
        const nu = 14;
        const nv = 18;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const v = i / (nu - 1);
            const zPos = -v * 0.080;
            const wCurve = 0.037 + 0.007 * Math.sin(v * Math.PI * 0.85);
            const tCurve = lerpNum(0.022, 0.017, v);

            for (let j = 0; j < nv; j++) {
                const u = j / (nv - 1);
                const th = u * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);

                const arch = sinT > 0 ? Math.pow(sinT, 1.2) * tCurve : -Math.pow(-sinT, 1.3) * tCurve * 0.72;
                const idx = i * nv + j;
                positions[idx * 3] = cosT * wCurve;
                positions[idx * 3 + 1] = arch;
                positions[idx * 3 + 2] = zPos;
                uvs[idx * 2] = u;
                uvs[idx * 2 + 1] = v;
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

    function createFingerSegGeo(ThreeMod, geoBucket, len, rStart, rEnd) {
        const nu = 8;
        const nv = 12;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const zPos = -t * len;
            const taper = lerpNum(rStart, rEnd, t);

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);
                const idx = i * nv + j;
                positions[idx * 3] = taper * cosT;
                positions[idx * 3 + 1] = taper * 0.9 * sinT;
                positions[idx * 3 + 2] = zPos;
                uvs[idx * 2] = 0.5 + 0.45 * cosT;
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

        const geo = new ThreeMod.BufferGeometry();
        geo.setAttribute('position', new ThreeMod.BufferAttribute(positions, 3));
        geo.setAttribute('uv', new ThreeMod.BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        geoBucket.push(geo);
        return geo;
    }

    function createEnemyGeometriesBundle(ThreeMod, geoBucket) {
        const torsoGeo = createTorsoGeo(ThreeMod, geoBucket);
        const plateCarrierGeo = createContouredPlateCarrierGeo(ThreeMod, geoBucket);

        const lShoulderShellGeo = createShoulderArmorShellGeo(ThreeMod, geoBucket, -1);
        const rShoulderShellGeo = createShoulderArmorShellGeo(ThreeMod, geoBucket, 1);

        const lFmaRailGeo = createFmaRailArcGeo(ThreeMod, geoBucket, -1);
        const rFmaRailGeo = createFmaRailArcGeo(ThreeMod, geoBucket, 1);

        const pouchMagGeo = createCurvedPouchGeo(ThreeMod, geoBucket, 0.044, 0.104, 0.028, 0.04);
        const pouchUtilityGeo = createCurvedPouchGeo(ThreeMod, geoBucket, 0.056, 0.092, 0.034, 0.06);
        const pouchAdminGeo = createCurvedPouchGeo(ThreeMod, geoBucket, 0.112, 0.098, 0.024, 0.05);

        const lUpperArmGeo = createLimbGeo(ThreeMod, geoBucket, 0.25, 0.062, 0.056, 0.052, 0.048, 1);
        const rUpperArmGeo = createLimbGeo(ThreeMod, geoBucket, 0.25, 0.061, 0.055, 0.051, 0.047, 2);
        const lForearmGeo = createLimbGeo(ThreeMod, geoBucket, 0.23, 0.052, 0.047, 0.040, 0.036, 3);
        const rForearmGeo = createLimbGeo(ThreeMod, geoBucket, 0.23, 0.051, 0.046, 0.039, 0.035, 4);

        const lThighGeo = createLimbGeo(ThreeMod, geoBucket, 0.37, 0.088, 0.080, 0.072, 0.066, 5);
        const rThighGeo = createLimbGeo(ThreeMod, geoBucket, 0.37, 0.087, 0.079, 0.071, 0.065, 6);
        const lShinGeo = createLimbGeo(ThreeMod, geoBucket, 0.32, 0.068, 0.063, 0.052, 0.049, 7);
        const rShinGeo = createLimbGeo(ThreeMod, geoBucket, 0.32, 0.067, 0.062, 0.051, 0.048, 8);

        const elbowSleeveGeo = createJointSleeveGeo(ThreeMod, geoBucket, 0.048, 0.062, 11);
        const kneeSleeveGeo = createJointSleeveGeo(ThreeMod, geoBucket, 0.064, 0.080, 23);

        const elbowPadGeo = createCurvedPadGeo(ThreeMod, geoBucket, 0.054, 0.052, 0.050, Math.PI * 0.65, Math.PI);
        const kneePadGeo = createCurvedPadGeo(ThreeMod, geoBucket, 0.088, 0.094, 0.070, Math.PI * 0.70, Math.PI);
        const groinPadGeo = createCurvedPadGeo(ThreeMod, geoBucket, 0.155, 0.115, 0.158, Math.PI * 0.44, Math.PI);

        const bootUpperGeo = createThickCombatBootUpperGeo(ThreeMod, geoBucket);
        const bootMidsoleGeo = createThickBootSoleGeo(ThreeMod, geoBucket, 1.0, 0.013);
        const bootOutsoleGeo = createThickBootSoleGeo(ThreeMod, geoBucket, 1.05, 0.014);
        const bootHeelPadGeo = createCurvedPadGeo(ThreeMod, geoBucket, 0.088, 0.068, 0.062, Math.PI * 0.85, 0);

        const palmGeo = createPalmGeo(ThreeMod, geoBucket);
        const fingerSegGeo = createFingerSegGeo(ThreeMod, geoBucket, 0.020, 0.0082, 0.0068);
        const thumbSegGeo = createFingerSegGeo(ThreeMod, geoBucket, 0.018, 0.0095, 0.0080);

        geoBucket.push(
            torsoGeo, plateCarrierGeo,
            lShoulderShellGeo, rShoulderShellGeo,
            lFmaRailGeo, rFmaRailGeo,
            pouchMagGeo, pouchUtilityGeo, pouchAdminGeo,
            lUpperArmGeo, rUpperArmGeo, lForearmGeo, rForearmGeo,
            lThighGeo, rThighGeo, lShinGeo, rShinGeo,
            elbowSleeveGeo, kneeSleeveGeo,
            elbowPadGeo, kneePadGeo, groinPadGeo,
            bootUpperGeo, bootMidsoleGeo, bootOutsoleGeo, bootHeelPadGeo,
            palmGeo, fingerSegGeo, thumbSegGeo
        );

        return {
            torsoGeo, plateCarrierGeo,
            lShoulderShellGeo, rShoulderShellGeo,
            lFmaRailGeo, rFmaRailGeo,
            pouchMagGeo, pouchUtilityGeo, pouchAdminGeo,
            lUpperArmGeo, rUpperArmGeo, lForearmGeo, rForearmGeo,
            lThighGeo, rThighGeo, lShinGeo, rShinGeo,
            elbowSleeveGeo, kneeSleeveGeo,
            elbowPadGeo, kneePadGeo, groinPadGeo,
            bootUpperGeo, bootMidsoleGeo, bootOutsoleGeo, bootHeelPadGeo,
            palmGeo, fingerSegGeo, thumbSegGeo
        };
    }

    // 建立完整立體分件作戰靴（厚底外底＋中底＋包覆鞋面＋鞋頭護片＋鞋舌＋鞋帶）
    function buildSolidCombatBoot(ThreeMod, legPivot, g, m) {
        const bootRoot = new ThreeMod.Group();
        bootRoot.position.set(0, -0.69, 0);

        // 最底層齒紋外底
        const outsole = new ThreeMod.Mesh(g.bootOutsoleGeo, m.bootSole);
        outsole.position.set(0, -0.056, 0);
        outsole.castShadow = true;
        outsole.receiveShadow = true;
        bootRoot.add(outsole);

        // 中底緩震層
        const midsole = new ThreeMod.Mesh(g.bootMidsoleGeo, m.bootMidsole);
        midsole.position.set(0, -0.041, 0);
        midsole.castShadow = true;
        midsole.receiveShadow = true;
        bootRoot.add(midsole);

        // 立體鞋面與腳踝筒身
        const bootUpper = new ThreeMod.Mesh(g.bootUpperGeo, m.bootUpper);
        bootUpper.position.set(0, -0.006, 0);
        bootUpper.castShadow = true;
        bootUpper.receiveShadow = true;
        bootRoot.add(bootUpper);

        // 後跟補強護片
        const heelPad = new ThreeMod.Mesh(g.bootHeelPadGeo, m.bootToeCap);
        heelPad.position.set(0, 0.016, 0.012);
        heelPad.castShadow = true;
        bootRoot.add(heelPad);

        // 腳尖包膠護片
        const toeCap = new ThreeMod.Mesh(
            new ThreeMod.SphereGeometry(0.054, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
            m.bootToeCap
        );
        toeCap.scale.set(1.0, 0.68, 1.18);
        toeCap.position.set(0, -0.008, -0.142);
        toeCap.castShadow = true;
        bootRoot.add(toeCap);

        // 鞋舌與多道鞋帶
        const tongue = new ThreeMod.Mesh(
            new ThreeMod.BoxGeometry(0.056, 0.068, 0.016),
            m.bootToeCap
        );
        tongue.position.set(0, 0.036, -0.068);
        tongue.rotation.x = 0.28;
        bootRoot.add(tongue);

        for (let l = 0; l < 4; l++) {
            const lace = new ThreeMod.Mesh(
                new ThreeMod.BoxGeometry(0.050, 0.007, 0.012),
                m.bootLace
            );
            lace.position.set(0, 0.018 + l * 0.014, -0.112 + l * 0.015);
            lace.rotation.x = 0.24;
            bootRoot.add(lace);
        }

        legPivot.add(bootRoot);
        return bootRoot;
    }

    function buildSculptedHand(ThreeMod, parentGroup, sideSign, geos, mats, gripCurl) {
        const handGroup = new ThreeMod.Group();
        handGroup.scale.set(1.05, 1.05, 1.05);
        parentGroup.add(handGroup);

        const wristCuff = new ThreeMod.Mesh(
            new ThreeMod.CylinderGeometry(0.035, 0.037, 0.016, 16),
            mats.gloveMatte
        );
        handGroup.add(wristCuff);

        const palmMesh = new ThreeMod.Mesh(geos.palmGeo, mats.gloveMatte);
        palmMesh.position.set(0, -0.005, -0.008);
        palmMesh.rotation.x = -0.10;
        palmMesh.castShadow = true;
        handGroup.add(palmMesh);

        const curl = typeof gripCurl === 'number' ? gripCurl : 0.85;
        const fingerScales = [0.88, 1.0, 0.94, 0.78];

        for (let i = 0; i < 4; i++) {
            const xOff = (-1.5 + i) * 0.0155;
            const fScale = fingerScales[i];

            const knuckle = new ThreeMod.Mesh(
                new ThreeMod.BoxGeometry(0.013, 0.007, 0.013),
                mats.glovePad
            );
            knuckle.position.set(xOff, 0.003, -0.084);
            knuckle.rotation.x = -0.16;
            handGroup.add(knuckle);

            const f1 = new ThreeMod.Group();
            f1.position.set(xOff, -0.005, -0.088);
            f1.rotation.x = curl * 0.72;
            handGroup.add(f1);

            const s1 = new ThreeMod.Mesh(geos.fingerSegGeo, mats.gloveMatte);
            s1.scale.set(1, 1, fScale);
            s1.castShadow = true;
            f1.add(s1);

            const f2 = new ThreeMod.Group();
            f2.position.set(0, 0, -0.020 * fScale);
            f2.rotation.x = curl * 0.68;
            f1.add(f2);

            const s2 = new ThreeMod.Mesh(geos.fingerSegGeo, mats.gloveMatte);
            s2.scale.set(0.92, 0.92, fScale * 0.85);
            s2.castShadow = true;
            f2.add(s2);
        }

        const thumb = new ThreeMod.Group();
        thumb.position.set(sideSign * 0.032, -0.004, -0.038);
        thumb.rotation.set(0.28, sideSign * -0.50, sideSign * 0.22);
        handGroup.add(thumb);

        const tSeg = new ThreeMod.Mesh(geos.thumbSegGeo, mats.glovePad);
        tSeg.castShadow = true;
        thumb.add(tSeg);

        return handGroup;
    }

    function buildEnemyM4UrgiRifle(THREE, m) {
        const rifleGroup = new THREE.Group();
        rifleGroup.name = 'EnemyM4UrgiRifle';

        const upperRec = new THREE.Mesh(
            new THREE.BoxGeometry(0.044, 0.048, 0.20),
            m.gunMetal
        );
        upperRec.position.set(0, 0.008, -0.05);
        upperRec.castShadow = true;
        rifleGroup.add(upperRec);

        const lowerRec = new THREE.Mesh(
            new THREE.BoxGeometry(0.040, 0.040, 0.16),
            m.gunMetal
        );
        lowerRec.position.set(0, -0.024, -0.036);
        lowerRec.castShadow = true;
        rifleGroup.add(lowerRec);

        const grip = new THREE.Mesh(
            new THREE.BoxGeometry(0.032, 0.086, 0.042),
            m.gunMetal
        );
        grip.position.set(0, -0.072, -0.006);
        grip.rotation.x = 0.24;
        rifleGroup.add(grip);

        const hgGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.32, 6);
        hgGeo.rotateX(Math.PI / 2);
        hgGeo.rotateZ(Math.PI / 6);
        const handguard = new THREE.Mesh(hgGeo, m.gunRailTan);
        handguard.scale.set(1.05, 0.96, 1.0);
        handguard.position.set(0, 0.010, -0.30);
        handguard.castShadow = true;
        rifleGroup.add(handguard);

        const topRail = new THREE.Mesh(
            new THREE.BoxGeometry(0.022, 0.008, 0.31),
            m.gunBarrel
        );
        topRail.position.set(0, 0.037, -0.30);
        rifleGroup.add(topRail);

        const barrel = new THREE.Mesh(
            new THREE.CylinderGeometry(0.009, 0.011, 0.13, 14).rotateX(Math.PI / 2),
            m.gunBarrel
        );
        barrel.position.set(0, 0.012, -0.49);
        rifleGroup.add(barrel);

        const flashHider = new THREE.Mesh(
            new THREE.CylinderGeometry(0.013, 0.013, 0.034, 12).rotateX(Math.PI / 2),
            m.gunMetal
        );
        flashHider.position.set(0, 0.012, -0.565);
        rifleGroup.add(flashHider);

        const bufferTube = new THREE.Mesh(
            new THREE.CylinderGeometry(0.013, 0.013, 0.17, 12).rotateX(Math.PI / 2),
            m.gunMetal
        );
        bufferTube.position.set(0, 0.004, 0.14);
        rifleGroup.add(bufferTube);

        const stockTop = new THREE.Mesh(
            new THREE.BoxGeometry(0.038, 0.015, 0.17),
            m.gunRailTan
        );
        stockTop.position.set(0, 0.017, 0.15);
        rifleGroup.add(stockTop);

        const stockButt = new THREE.Mesh(
            new THREE.BoxGeometry(0.042, 0.118, 0.020),
            m.gunMetal
        );
        stockButt.position.set(0, -0.032, 0.235);
        rifleGroup.add(stockButt);

        const mag = new THREE.Mesh(
            new THREE.BoxGeometry(0.034, 0.138, 0.066),
            m.gunMetal
        );
        mag.position.set(0, -0.100, -0.080);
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
            this.rootGroup.scale.set(1.05, 1.05, 1.05);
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

            // --- 1. 貼身制服軀幹＋前後左右完整環繞戰術背心＋MOLLE 織帶與扣具 ---
            this.torsoMesh = new THREE.Mesh(g.torsoGeo, m.uniform);
            this.torsoMesh.position.set(0, 1.13, 0);
            this.torsoMesh.castShadow = true;
            this.torsoMesh.receiveShadow = true;
            this.bodyPivot.add(this.torsoMesh);

            // 前後相連包覆背心主體（胸板＋背板＋兩側腰封）
            const plateCarrier = new THREE.Mesh(g.plateCarrierGeo, m.vestOlive);
            plateCarrier.position.set(0, 1.155, 0);
            plateCarrier.castShadow = true;
            plateCarrier.receiveShadow = true;
            this.bodyPivot.add(plateCarrier);

            // 背心上下緣補強織帶包邊（完整環繞）
            for (const yTrim of [0.935, 1.375]) {
                const rim = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.205, 0.205, 0.014, 28, 1, true),
                    m.vestCharcoal
                );
                rim.scale.set(1.0, 1.0, 0.84);
                rim.position.set(0, yTrim, 0);
                this.bodyPivot.add(rim);
            }

            // 頸部戰術護領與布料皺褶
            const neckMesh = new THREE.Mesh(
                new THREE.CylinderGeometry(0.072, 0.088, 0.12, 18),
                m.balaclava
            );
            neckMesh.position.set(0, 1.43, 0.004);
            this.bodyPivot.add(neckMesh);

            const collarGuard = new THREE.Mesh(
                new THREE.CylinderGeometry(0.098, 0.116, 0.045, 20, 1, true),
                m.vestCharcoal
            );
            collarGuard.position.set(0, 1.395, 0.004);
            this.bodyPivot.add(collarGuard);

            // 胸前行政袋與徽章（緊貼胸板前緣，無浮空或硬塞方塊）
            const chestAdmin = new THREE.Mesh(g.pouchAdminGeo, m.vestCoyote);
            chestAdmin.position.set(0, 1.275, -0.178);
            this.bodyPivot.add(chestAdmin);

            const badgeDisc = new THREE.Mesh(
                new THREE.CylinderGeometry(0.032, 0.032, 0.007, 20).rotateX(Math.PI / 2),
                m.vestCharcoal
            );
            badgeDisc.position.set(0, 1.275, -0.193);
            this.bodyPivot.add(badgeDisc);

            // 胸前四聯彈匣袋（緊貼胸板下緣，帶織帶固定帶）
            const magX = [-0.126, -0.042, 0.042, 0.126];
            for (let i = 0; i < magX.length; i++) {
                const xPos = magX[i];
                const magPouch = new THREE.Mesh(
                    g.pouchMagGeo,
                    i === 1 ? m.vestCoyote : m.vestCharcoal
                );
                magPouch.position.set(xPos, 1.125, -0.178);
                magPouch.castShadow = true;
                this.bodyPivot.add(magPouch);

                const tab = new THREE.Mesh(
                    new THREE.BoxGeometry(0.036, 0.012, 0.032),
                    m.webbingTan
                );
                tab.position.set(xPos, 1.168, -0.178);
                this.bodyPivot.add(tab);
            }

            // 後背板 MOLLE 織帶排與雜物包（與背心一體）
            for (let r = 0; r < 3; r++) {
                const backWeb = new THREE.Mesh(
                    new THREE.BoxGeometry(0.24, 0.012, 0.010),
                    m.webbingTan
                );
                backWeb.position.set(0, 1.14 + r * 0.055, 0.176);
                this.bodyPivot.add(backWeb);
            }
            const backPack = new THREE.Mesh(g.pouchAdminGeo, m.vestCharcoal);
            backPack.scale.set(1.25, 1.15, 1.25);
            backPack.position.set(0, 1.22, 0.184);
            backPack.castShadow = true;
            this.bodyPivot.add(backPack);

            // 雙肩寬幅肩帶（連接胸板與背板）＋快拆扣具
            for (const side of [-1, 1]) {
                const strap = new THREE.Mesh(
                    new THREE.BoxGeometry(0.062, 0.018, 0.32),
                    m.vestCoyote
                );
                strap.position.set(side * 0.108, 1.388, 0.0);
                strap.rotation.z = side * 0.14;
                this.bodyPivot.add(strap);

                const buckle = new THREE.Mesh(
                    new THREE.BoxGeometry(0.064, 0.022, 0.036),
                    m.webbingTan
                );
                buckle.position.set(side * 0.108, 1.382, -0.092);
                buckle.rotation.z = side * 0.14;
                this.bodyPivot.add(buckle);

                // 左右側腰封副包（緊貼腰封側壁）
                const sidePouch = new THREE.Mesh(
                    g.pouchUtilityGeo,
                    side > 0 ? m.vestCoyote : m.vestCharcoal
                );
                sidePouch.position.set(side * 0.205, 1.135, -0.020);
                sidePouch.rotation.y = side * 0.28;
                this.bodyPivot.add(sidePouch);
            }

            // --- 2. 環繞腰帶與弧形貼合腰掛模組 ---
            const groinPad = new THREE.Mesh(g.groinPadGeo, m.vestCoyote);
            groinPad.position.set(0, 0.895, -0.012);
            groinPad.rotation.x = 0.20;
            groinPad.castShadow = true;
            this.bodyPivot.add(groinPad);

            const beltBase = new THREE.Mesh(
                new THREE.CylinderGeometry(0.186, 0.182, 0.068, 28),
                m.vestCharcoal
            );
            beltBase.scale.set(1.06, 1.0, 0.80);
            beltBase.position.set(0, 0.845, 0);
            beltBase.castShadow = true;
            this.bodyPivot.add(beltBase);

            const beltTrim = new THREE.Mesh(
                new THREE.CylinderGeometry(0.189, 0.189, 0.018, 28),
                m.webbingTan
            );
            beltTrim.scale.set(1.06, 1.0, 0.80);
            beltTrim.position.set(0, 0.845, 0);
            this.bodyPivot.add(beltTrim);

            const beltBuckle = new THREE.Mesh(
                new THREE.BoxGeometry(0.056, 0.048, 0.016),
                m.railMatte
            );
            beltBuckle.position.set(0, 0.845, -0.156);
            this.bodyPivot.add(beltBuckle);

            // 腰掛包沿腰身弧度排列，每個都有腰帶扣環與織帶
            const hipPouches = [
                { x: -0.158, z: -0.110, rotY: 0.42, geo: g.pouchUtilityGeo, mat: m.vestCoyote },
                { x: -0.078, z: -0.146, rotY: 0.16, geo: g.pouchMagGeo, mat: m.vestCharcoal },
                { x: 0.084, z: -0.144, rotY: -0.20, geo: g.pouchMagGeo, mat: m.webbingTan },
                { x: 0.164, z: -0.102, rotY: -0.46, geo: g.pouchUtilityGeo, mat: m.vestCharcoal },
                { x: 0.0, z: 0.156, rotY: 0, geo: g.pouchAdminGeo, mat: m.vestCharcoal }
            ];
            for (let i = 0; i < hipPouches.length; i++) {
                const hp = hipPouches[i];
                const hGroup = new THREE.Group();
                hGroup.position.set(hp.x, 0.825, hp.z);
                hGroup.rotation.y = hp.rotY;
                this.bodyPivot.add(hGroup);

                const pMesh = new THREE.Mesh(hp.geo, hp.mat);
                pMesh.castShadow = true;
                hGroup.add(pMesh);

                const loop = new THREE.Mesh(
                    new THREE.BoxGeometry(0.044, 0.028, 0.036),
                    m.webbingTan
                );
                loop.position.set(0, 0.022, 0);
                hGroup.add(loop);
            }

            // --- 3. FMA 戰術頭盔、弧形側導軌、電筒、線材、電池包、立體護目鏡與雙筒夜視儀 ---
            this.headGroup = new THREE.Group();
            this.headGroup.position.set(0, SOLDIER_SPECS.headCenterY, 0);
            this.bodyPivot.add(this.headGroup);

            const skullGeo = new THREE.SphereGeometry(0.124, 24, 20);
            skullGeo.scale(0.92, 1.12, 1.06);
            this.headMesh = new THREE.Mesh(skullGeo, m.balaclava);
            this.headMesh.position.set(0, 0, 0.004);
            this.headMesh.castShadow = true;
            this.headGroup.add(this.headMesh);

            const maskGeo = new THREE.SphereGeometry(0.096, 18, 14);
            maskGeo.scale(0.94, 0.84, 1.04);
            const maskMesh = new THREE.Mesh(maskGeo, m.balaclava);
            maskMesh.position.set(0, -0.072, -0.012);
            this.headGroup.add(maskMesh);

            const helmetGeo = new THREE.SphereGeometry(0.146, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.65);
            helmetGeo.scale(0.97, 1.05, 1.12);
            const helmetMesh = new THREE.Mesh(helmetGeo, m.helmetOlive);
            helmetMesh.position.set(0, 0.022, 0.010);
            helmetMesh.castShadow = true;
            this.headGroup.add(helmetMesh);

            const helmetEdge = new THREE.Mesh(
                new THREE.TorusGeometry(0.135, 0.009, 10, 26).rotateX(Math.PI / 2),
                m.helmetCoyote
            );
            helmetEdge.scale.set(0.97, 1.12, 1.0);
            helmetEdge.position.set(0, 0.014, 0.010);
            this.headGroup.add(helmetEdge);

            // 頭盔頂部魔鬼氈與 IFF 標誌
            const topPatch = new THREE.Mesh(
                new THREE.BoxGeometry(0.088, 0.010, 0.112),
                m.helmetCoyote
            );
            topPatch.position.set(0, 0.166, 0.012);
            topPatch.rotation.x = 0.06;
            this.headGroup.add(topPatch);

            const iffBlock = new THREE.Mesh(
                new THREE.BoxGeometry(0.032, 0.014, 0.048),
                m.railMatte
            );
            iffBlock.position.set(0, 0.174, 0.036);
            this.headGroup.add(iffBlock);

            // 頭盔後方夜視儀電池包與連接電線
            const battPack = new THREE.Mesh(
                new THREE.BoxGeometry(0.082, 0.052, 0.028),
                m.railMatte
            );
            battPack.position.set(0, 0.070, 0.162);
            battPack.rotation.x = -0.14;
            this.headGroup.add(battPack);

            const battStrap = new THREE.Mesh(
                new THREE.BoxGeometry(0.048, 0.014, 0.010),
                m.webbingTan
            );
            battStrap.position.set(0, 0.092, 0.175);
            this.headGroup.add(battStrap);

            const cableCurve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(0.036, 0.070, 0.162),
                new THREE.Vector3(0.120, 0.082, 0.110),
                new THREE.Vector3(0.142, 0.088, 0.005),
                new THREE.Vector3(0.110, 0.084, -0.110),
                new THREE.Vector3(0.026, 0.082, -0.148)
            ]);
            const cableMesh = new THREE.Mesh(
                new THREE.TubeGeometry(cableCurve, 20, 0.0038, 6, false),
                m.wire
            );
            this.headGroup.add(cableMesh);

            // 弧形包覆戰術護目鏡（貼合眼眶弧度，避免生硬方框）
            const goggleShell = new THREE.Mesh(
                createCurvedPadGeo(THREE, this.geometries ? [this.geometries[0]] : [], 0.195, 0.046, 0.128, Math.PI * 0.72, Math.PI),
                m.goggleFrame
            );
            goggleShell.position.set(0, 0.012, -0.006);
            this.headGroup.add(goggleShell);

            const goggleVisor = new THREE.Mesh(
                createCurvedPadGeo(THREE, [], 0.176, 0.034, 0.134, Math.PI * 0.68, Math.PI),
                m.goggleAmber
            );
            goggleVisor.position.set(0, 0.012, -0.006);
            this.headGroup.add(goggleVisor);

            // 前額夜視儀底座與雙筒夜視儀本體
            const nvgMount = new THREE.Mesh(
                new THREE.BoxGeometry(0.058, 0.046, 0.028),
                m.railMatte
            );
            nvgMount.position.set(0, 0.072, -0.142);
            nvgMount.rotation.x = -0.18;
            this.headGroup.add(nvgMount);

            this.nvgPivot = new THREE.Group();
            this.nvgPivot.position.set(0, 0.088, -0.152);
            this.nvgPivot.rotation.x = -0.78;
            this.headGroup.add(this.nvgPivot);

            const nvgBridge = new THREE.Mesh(
                new THREE.BoxGeometry(0.088, 0.022, 0.032),
                m.nvgBody
            );
            this.nvgPivot.add(nvgBridge);

            const nvgDial = new THREE.Mesh(
                new THREE.CylinderGeometry(0.010, 0.010, 0.012, 12).rotateX(Math.PI / 2),
                m.nvgMetal
            );
            nvgDial.position.set(0, 0.003, -0.020);
            this.nvgPivot.add(nvgDial);

            for (const side of [-1, 1]) {
                const pod = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.020, 0.022, 0.074, 16).rotateX(Math.PI / 2),
                    m.nvgBody
                );
                pod.position.set(side * 0.032, -0.004, -0.042);
                this.nvgPivot.add(pod);

                const collar = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.023, 0.023, 0.011, 16).rotateX(Math.PI / 2),
                    m.nvgMetal
                );
                collar.position.set(side * 0.032, -0.004, -0.064);
                this.nvgPivot.add(collar);

                const lens = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.017, 0.017, 0.009, 16).rotateX(Math.PI / 2),
                    m.nvgLens
                );
                lens.position.set(side * 0.032, -0.004, -0.080);
                this.nvgPivot.add(lens);

                const fmaRail = new THREE.Mesh(
                    side > 0 ? g.rFmaRailGeo : g.lFmaRailGeo,
                    m.railMatte
                );
                this.headGroup.add(fmaRail);

                const earCup = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.044, 0.044, 0.024, 18).rotateZ(Math.PI / 2),
                    m.helmetOlive
                );
                earCup.position.set(side * 0.128, -0.014, 0.010);
                this.headGroup.add(earCup);
            }

            // 右側導軌戰術電筒
            const torchMount = new THREE.Mesh(
                new THREE.BoxGeometry(0.022, 0.020, 0.030),
                m.railMatte
            );
            torchMount.position.set(0.148, 0.034, -0.020);
            this.headGroup.add(torchMount);

            const torchTube = new THREE.Mesh(
                new THREE.CylinderGeometry(0.012, 0.011, 0.068, 12).rotateX(Math.PI / 2),
                m.nvgMetal
            );
            torchTube.position.set(0.158, 0.034, -0.038);
            this.headGroup.add(torchTube);

            const torchBulb = new THREE.Mesh(
                new THREE.CylinderGeometry(0.010, 0.010, 0.006, 12).rotateX(Math.PI / 2),
                m.torchGlow
            );
            torchBulb.position.set(0.158, 0.034, -0.074);
            this.headGroup.add(torchBulb);

            // 左側耳機麥克風線
            const micWire = new THREE.Mesh(
                new THREE.TubeGeometry(
                    new THREE.CatmullRomCurve3([
                        new THREE.Vector3(-0.128, -0.042, 0.014),
                        new THREE.Vector3(-0.165, -0.13, 0.028),
                        new THREE.Vector3(-0.180, -0.24, -0.010)
                    ]),
                    12,
                    0.0035,
                    6,
                    false
                ),
                m.wire
            );
            this.headGroup.add(micWire);

            // --- 4. 貼合肩甲、手臂與步槍持握 ---
            this.weaponHoldGroup = new THREE.Group();
            this.weaponHoldGroup.position.set(0.055, 1.22, -0.14);
            this.weaponHoldGroup.rotation.set(-0.02, -0.12, -0.02);
            this.bodyPivot.add(this.weaponHoldGroup);

            const rifle = buildEnemyM4UrgiRifle(THREE, m);
            this.weaponHoldGroup.add(rifle);

            this.rightArmPivot = new THREE.Group();
            this.rightArmPivot.position.set(0.212, 1.31, 0.0);
            this.bodyPivot.add(this.rightArmPivot);

            const rPauldron = new THREE.Mesh(g.rShoulderShellGeo, m.vestOlive);
            rPauldron.position.set(0.004, 0.008, 0);
            rPauldron.castShadow = true;
            this.rightArmPivot.add(rPauldron);

            const rUpperGroup = new THREE.Group();
            rUpperGroup.rotation.set(-0.52, 0.12, -0.16);
            const rUpperMesh = new THREE.Mesh(g.rUpperArmGeo, m.sleeve);
            rUpperMesh.castShadow = true;
            rUpperGroup.add(rUpperMesh);
            this.rightArmPivot.add(rUpperGroup);

            const rElbowSleeve = new THREE.Mesh(g.elbowSleeveGeo, m.sleeve);
            rElbowSleeve.position.set(0.038, -0.20, -0.125);
            rElbowSleeve.rotation.set(0.45, 0.2, 0.12);
            this.rightArmPivot.add(rElbowSleeve);

            const rElbowPad = new THREE.Mesh(g.elbowPadGeo, m.vestCoyote);
            rElbowPad.position.set(0.038, -0.20, -0.125);
            rElbowPad.rotation.set(0.45, 0.2, 0.12);
            this.rightArmPivot.add(rElbowPad);

            const rForearmGroup = new THREE.Group();
            rForearmGroup.position.set(0.038, -0.20, -0.125);
            rForearmGroup.rotation.set(1.02, 0.32, 0.22);
            const rForearmMesh = new THREE.Mesh(g.rForearmGeo, m.sleeve);
            rForearmMesh.castShadow = true;
            rForearmGroup.add(rForearmMesh);
            this.rightArmPivot.add(rForearmGroup);

            const rHand = buildSculptedHand(THREE, this.rightArmPivot, 1, g, m, 0.90);
            rHand.position.set(-0.145, -0.110, -0.140);
            rHand.rotation.set(0.15, -0.25, 0.10);
            this.rightArmPivot.add(rHand);

            this.leftArmPivot = new THREE.Group();
            this.leftArmPivot.position.set(-0.212, 1.31, 0.0);
            this.bodyPivot.add(this.leftArmPivot);

            const lPauldron = new THREE.Mesh(g.lShoulderShellGeo, m.vestOlive);
            lPauldron.position.set(-0.004, 0.008, 0);
            lPauldron.castShadow = true;
            this.leftArmPivot.add(lPauldron);

            const lSleeveBadge = new THREE.Mesh(
                new THREE.BoxGeometry(0.008, 0.052, 0.058),
                m.vestCoyote
            );
            lSleeveBadge.position.set(-0.056, -0.100, 0);
            this.leftArmPivot.add(lSleeveBadge);

            const lUpperGroup = new THREE.Group();
            lUpperGroup.rotation.set(-0.65, -0.20, 0.22);
            const lUpperMesh = new THREE.Mesh(g.lUpperArmGeo, m.sleeve);
            lUpperMesh.castShadow = true;
            lUpperGroup.add(lUpperMesh);
            this.leftArmPivot.add(lUpperGroup);

            const lElbowSleeve = new THREE.Mesh(g.elbowSleeveGeo, m.sleeve);
            lElbowSleeve.position.set(-0.044, -0.188, -0.142);
            lElbowSleeve.rotation.set(0.48, -0.22, -0.14);
            this.leftArmPivot.add(lElbowSleeve);

            const lElbowPad = new THREE.Mesh(g.elbowPadGeo, m.vestCoyote);
            lElbowPad.position.set(-0.044, -0.188, -0.142);
            lElbowPad.rotation.set(0.48, -0.22, -0.14);
            this.leftArmPivot.add(lElbowPad);

            const lForearmGroup = new THREE.Group();
            lForearmGroup.position.set(-0.044, -0.188, -0.142);
            lForearmGroup.rotation.set(1.12, -0.38, -0.28);
            const lForearmMesh = new THREE.Mesh(g.lForearmGeo, m.sleeve);
            lForearmMesh.castShadow = true;
            lForearmGroup.add(lForearmMesh);
            this.leftArmPivot.add(lForearmGroup);

            const lHand = buildSculptedHand(THREE, this.leftArmPivot, -1, g, m, 0.88);
            lHand.position.set(0.258, -0.102, -0.420);
            lHand.rotation.set(0.08, 0.20, -0.20);
            this.leftArmPivot.add(lHand);

            // --- 5. 腿部、護膝、腿掛槍套與厚實分件作戰靴 ---
            this.leftLegPivot = new THREE.Group();
            this.leftLegPivot.position.set(-0.112, 0.81, 0);

            const lThighMesh = new THREE.Mesh(g.lThighGeo, m.uniform);
            lThighMesh.castShadow = true;
            this.leftLegPivot.add(lThighMesh);

            const lKneeSleeve = new THREE.Mesh(g.kneeSleeveGeo, m.uniform);
            lKneeSleeve.position.set(0, -0.365, -0.004);
            this.leftLegPivot.add(lKneeSleeve);

            const lKneePad = new THREE.Mesh(g.kneePadGeo, m.vestCoyote);
            lKneePad.position.set(0, -0.365, -0.008);
            this.leftLegPivot.add(lKneePad);

            const lShinMesh = new THREE.Mesh(g.lShinGeo, m.uniform);
            lShinMesh.position.set(0, -0.37, 0);
            lShinMesh.castShadow = true;
            this.leftLegPivot.add(lShinMesh);

            buildSolidCombatBoot(THREE, this.leftLegPivot, g, m);
            this.bodyPivot.add(this.leftLegPivot);

            this.rightLegPivot = new THREE.Group();
            this.rightLegPivot.position.set(0.112, 0.81, 0);

            const rThighMesh = new THREE.Mesh(g.rThighGeo, m.uniform);
            rThighMesh.castShadow = true;
            this.rightLegPivot.add(rThighMesh);

            const legStrapTop = new THREE.Mesh(
                new THREE.CylinderGeometry(0.084, 0.084, 0.015, 18),
                m.vestCharcoal
            );
            legStrapTop.position.set(0, -0.145, 0);
            this.rightLegPivot.add(legStrapTop);

            const legStrapBot = new THREE.Mesh(
                new THREE.CylinderGeometry(0.080, 0.080, 0.015, 18),
                m.vestCharcoal
            );
            legStrapBot.position.set(0, -0.220, 0);
            this.rightLegPivot.add(legStrapBot);

            const holsterPanel = new THREE.Mesh(
                new THREE.BoxGeometry(0.032, 0.135, 0.088),
                m.vestCoyote
            );
            holsterPanel.position.set(0.084, -0.175, -0.010);
            holsterPanel.castShadow = true;
            this.rightLegPivot.add(holsterPanel);

            const holsterBox = new THREE.Mesh(
                new THREE.BoxGeometry(0.038, 0.115, 0.066),
                m.vestCharcoal
            );
            holsterBox.position.set(0.098, -0.185, -0.010);
            holsterBox.castShadow = true;
            this.rightLegPivot.add(holsterBox);

            const rKneeSleeve = new THREE.Mesh(g.kneeSleeveGeo, m.uniform);
            rKneeSleeve.position.set(0, -0.365, -0.004);
            this.rightLegPivot.add(rKneeSleeve);

            const rKneePad = new THREE.Mesh(g.kneePadGeo, m.vestCoyote);
            rKneePad.position.set(0, -0.365, -0.008);
            this.rightLegPivot.add(rKneePad);

            const rShinMesh = new THREE.Mesh(g.rShinGeo, m.uniform);
            rShinMesh.position.set(0, -0.37, 0);
            rShinMesh.castShadow = true;
            this.rightLegPivot.add(rShinMesh);

            buildSolidCombatBoot(THREE, this.rightLegPivot, g, m);
            this.bodyPivot.add(this.rightLegPivot);

            this._flashTargets = [
                { mesh: this.torsoMesh, origMat: m.uniform },
                { mesh: plateCarrier, origMat: m.vestOlive },
                { mesh: this.headMesh, origMat: m.balaclava },
                { mesh: helmetMesh, origMat: m.helmetOlive },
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

            const targetBodyY = this.isCrouching ? -0.28 : 0;
            this.bodyPivot.position.y = lerpNum(this.bodyPivot.position.y, targetBodyY, 1 - Math.exp(-12 * dt));
            this.bodyPivot.rotation.x = 0;

            const peekTarget = this.isPeeking ? 1.0 : 0.0;
            this._peekBlend = lerpNum(this._peekBlend, peekTarget, 1 - Math.exp(-14 * dt));
            const pDir = this.peekSide >= 0 ? 1 : -1;
            this.bodyPivot.position.x = pDir * 0.12 * this._peekBlend;
            this.bodyPivot.rotation.z = -pDir * 0.18 * this._peekBlend;
            if (this.headGroup) {
                this.headGroup.position.x = pDir * 0.04 * this._peekBlend;
                this.headGroup.rotation.z = -pDir * 0.12 * this._peekBlend;
            }

            const nvgTarget = this.nvgDeployed ? 1.0 : 0.0;
            this._nvgBlend = lerpNum(this._nvgBlend, nvgTarget, 1 - Math.exp(-12 * dt));
            if (this.nvgPivot) {
                this.nvgPivot.rotation.x = lerpNum(-0.78, 0.06, this._nvgBlend);
            }

            const spd = typeof moveSpeed === 'number' ? moveSpeed : 0;
            if (spd > 0.25) {
                this._walkPhase += (5.2 + spd * 1.2) * dt;
                const swing = Math.sin(this._walkPhase) * clampNum(spd * 0.08, 0.05, 0.28);
                this.leftLegPivot.rotation.x = swing;
                this.rightLegPivot.rotation.x = -swing;
                if (this.weaponHoldGroup) {
                    this.weaponHoldGroup.position.y = 1.22 + Math.abs(Math.sin(this._walkPhase)) * 0.01;
                }
            } else {
                const rest = Math.exp(-10 * dt);
                this.leftLegPivot.rotation.x *= rest;
                this.rightLegPivot.rotation.x *= rest;
                if (this.weaponHoldGroup) {
                    this.weaponHoldGroup.position.y = lerpNum(this.weaponHoldGroup.position.y, 1.22, 1 - rest);
                }
            }
        }

        getHitVolumes() {
            const crouchOffset = this.isCrouching ? -0.28 : 0;
            const peekX = this.position.x + (this.peekSide >= 0 ? 1 : -1) * 0.12 * this._peekBlend;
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
                    maxY: this.position.y + 1.48 + crouchOffset,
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
