/**
 * ============================================================================
 * 26_enemy_soldier_mesh.js
 * FMA 頭盔全配件（側導軌/電筒/線材/電池包/雙筒夜視儀）、前後相連戰術背心、
 * 一體化戰術腰掛與貼合肩甲重做版（骨架與外觀同步層 + 分段大腿/小腿關節）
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

    const DEG2RAD = Math.PI / 180.0;
    const LEFT_LEG_YAW_RAD = 10.0 * DEG2RAD;   // 左腳逆時針轉 5°
    const RIGHT_LEG_YAW_RAD = -10.0 * DEG2RAD; // 右腳順時針轉 5°

    const SOLDIER_SPECS = Object.freeze({
        radius: 0.46,
        totalHeight: 1.92,
        headCenterY: 1.65,
        headRadius: 0.19,
        torsoCenterY: 1.18,
        torsoHalfHeight: 0.37,
        palette: Object.freeze({
            armorOlive: 0x4f573b,
            armorTan: 0x766445,
            vestShell: 0x3b3831,
            vestWebbing: 0x5c5342,
            uniformCharcoal: 0x23211e,
            uniformSlate: 0x2d2a26,
            balaclava: 0x161412,
            helmetOlive: 0x3a402e,
            helmetTan: 0x6b5a3e,
            railBlack: 0x1d1f22,
            nvgHousing: 0x25272b,
            nvgAccent: 0x3a3e45,
            nvgOptic: 0x1f594b,
            goggleFrame: 0x1d1b18,
            goggleAmber: 0xc98922,
            pouchDark: 0x2a2620,
            pouchTan: 0x665438,
            gloveDark: 0x1f1d1a,
            gloveArmor: 0x5a4c35,
            bootUpper: 0x28241e,
            bootToe: 0x383228,
            bootMidsole: 0x201e1b,
            bootSole: 0x131210,
            bootLace: 0x9c8b70,
            cableDark: 0x151618,
            flashlightBeam: 0xffe8a3,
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

    function trackGeo(geoBucket, geo) {
        if (geo && Array.isArray(geoBucket)) {
            geoBucket.push(geo);
        }
        return geo;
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

        const leatherTex = buildClothPBRTextures(ThreeMod, texBucket, {
            seed: 9511,
            colors: [
                [38, 34, 29],
                [50, 45, 39],
                [32, 29, 25],
                [60, 54, 46]
            ],
            roughnessCenter: 0.54,
            normalStrength: 3.6,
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

        const vestShellMat = new ThreeMod.MeshStandardMaterial({
            map: vestTex.map,
            normalMap: vestTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.45, 1.45),
            roughnessMap: vestTex.roughnessMap,
            color: p.vestShell,
            roughness: 0.72,
            metalness: 0.18,
            side: ThreeMod.DoubleSide
        });

        const vestWebbingMat = new ThreeMod.MeshStandardMaterial({
            map: vestTex.map,
            normalMap: vestTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.3, 1.3),
            color: p.vestWebbing,
            roughness: 0.62,
            metalness: 0.24,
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
            color: p.armorTan,
            roughness: 0.56,
            metalness: 0.32,
            side: ThreeMod.DoubleSide
        });

        const helmetMat = new ThreeMod.MeshStandardMaterial({
            map: vestTex.map,
            normalMap: vestTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.35, 1.35),
            color: p.helmetOlive,
            roughness: 0.48,
            metalness: 0.44,
            side: ThreeMod.DoubleSide
        });

        const helmetTanMat = new ThreeMod.MeshStandardMaterial({
            map: vestTex.map,
            color: p.helmetTan,
            roughness: 0.52,
            metalness: 0.36
        });

        const railBlackMat = new ThreeMod.MeshStandardMaterial({
            color: p.railBlack,
            roughness: 0.34,
            metalness: 0.82
        });

        const nvgHousingMat = new ThreeMod.MeshStandardMaterial({
            color: p.nvgHousing,
            roughness: 0.32,
            metalness: 0.82
        });

        const nvgAccentMat = new ThreeMod.MeshStandardMaterial({
            color: p.nvgAccent,
            roughness: 0.28,
            metalness: 0.88
        });

        const nvgOpticMat = new ThreeMod.MeshPhysicalMaterial({
            color: p.nvgOptic,
            emissive: 0x0d3329,
            emissiveIntensity: 0.48,
            roughness: 0.08,
            metalness: 0.9,
            clearcoat: 0.95
        });

        const goggleFrameMat = new ThreeMod.MeshStandardMaterial({
            color: p.goggleFrame,
            roughness: 0.52,
            metalness: 0.3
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
            map: leatherTex.map,
            normalMap: leatherTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.25, 1.25),
            color: p.gloveDark,
            roughness: 0.64,
            metalness: 0.16
        });

        const gloveArmorMat = new ThreeMod.MeshStandardMaterial({
            map: vestTex.map,
            color: p.gloveArmor,
            roughness: 0.52,
            metalness: 0.3
        });

        const bootUpperMat = new ThreeMod.MeshStandardMaterial({
            map: leatherTex.map,
            normalMap: leatherTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.5, 1.5),
            bumpMap: leatherTex.bumpMap,
            bumpScale: 0.004,
            color: p.bootUpper,
            roughness: 0.62,
            metalness: 0.16,
            side: ThreeMod.DoubleSide
        });

        const bootToeMat = new ThreeMod.MeshStandardMaterial({
            map: leatherTex.map,
            normalMap: leatherTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.35, 1.35),
            color: p.bootToe,
            roughness: 0.5,
            metalness: 0.26,
            side: ThreeMod.DoubleSide
        });

        const bootMidsoleMat = new ThreeMod.MeshStandardMaterial({
            map: leatherTex.map,
            color: p.bootMidsole,
            roughness: 0.76,
            metalness: 0.14
        });

        const bootSoleMat = new ThreeMod.MeshStandardMaterial({
            map: leatherTex.map,
            color: p.bootSole,
            roughness: 0.88,
            metalness: 0.1
        });

        const bootLaceMat = new ThreeMod.MeshStandardMaterial({
            color: p.bootLace,
            roughness: 0.72,
            metalness: 0.1
        });

        const cableDarkMat = new ThreeMod.MeshStandardMaterial({
            color: p.cableDark,
            roughness: 0.48,
            metalness: 0.22
        });

        const flashlightBeamMat = new ThreeMod.MeshBasicMaterial({
            color: p.flashlightBeam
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
            vestShellMat,
            vestWebbingMat,
            armorOliveMat,
            armorTanMat,
            helmetMat,
            helmetTanMat,
            railBlackMat,
            nvgHousingMat,
            nvgAccentMat,
            nvgOpticMat,
            goggleFrameMat,
            goggleAmberMat,
            pouchDarkMat,
            pouchTanMat,
            gloveDarkMat,
            gloveArmorMat,
            bootUpperMat,
            bootToeMat,
            bootMidsoleMat,
            bootSoleMat,
            bootLaceMat,
            cableDarkMat,
            flashlightBeamMat,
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
            vestShell: vestShellMat,
            vestWebbing: vestWebbingMat,
            armorOlive: armorOliveMat,
            armorTan: armorTanMat,
            helmet: helmetMat,
            helmetTan: helmetTanMat,
            railBlack: railBlackMat,
            nvgHousing: nvgHousingMat,
            nvgAccent: nvgAccentMat,
            nvgOptic: nvgOpticMat,
            goggleFrame: goggleFrameMat,
            goggleAmber: goggleAmberMat,
            pouchDark: pouchDarkMat,
            pouchTan: pouchTanMat,
            gloveDark: gloveDarkMat,
            gloveArmor: gloveArmorMat,
            bootUpper: bootUpperMat,
            bootToe: bootToeMat,
            bootMidsole: bootMidsoleMat,
            bootSole: bootSoleMat,
            bootLace: bootLaceMat,
            cableDark: cableDarkMat,
            flashlightBeam: flashlightBeamMat,
            m4Receiver: m4ReceiverMat,
            m4SandRail: m4SandRailMat,
            m4Barrel: m4BarrelMat,
            m4Mag: m4MagMat,
            hitFlash: hitFlashMat
        };
    }

    function createWrapAroundVestGeo(ThreeMod, geoBucket) {
        const nu = 28;
        const nv = 48;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const yPos = lerpNum(-0.24, 0.24, t);

            const topShoulderCut = t > 0.82 ? lerpNum(1.0, 0.68, (t - 0.82) / 0.18) : 1.0;
            const botHemCut = t < 0.16 ? lerpNum(0.92, 1.0, t / 0.16) : 1.0;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);

                const frontBulge = sinT < -0.1 ? Math.pow(-sinT, 1.25) * 0.024 * Math.sin(clampNum((t - 0.08) / 0.84, 0, 1) * Math.PI) : 0;
                const backBulge = sinT > 0.1 ? Math.pow(sinT, 1.25) * 0.022 * Math.sin(clampNum((t - 0.08) / 0.84, 0, 1) * Math.PI) : 0;
                const sideCummerbund = Math.abs(cosT) > 0.55 ? 0.008 * Math.sin(t * 28.0) : 0;

                const rx = (0.214 * topShoulderCut * botHemCut + sideCummerbund) * cosT;
                const rz = (0.162 * topShoulderCut * botHemCut + frontBulge + backBulge) * sinT;

                const vIdx = i * nv + j;
                positions[vIdx * 3] = rx;
                positions[vIdx * 3 + 1] = yPos;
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
        return trackGeo(geoBucket, geo);
    }

    function createContouredShoulderPauldronGeo(ThreeMod, geoBucket, sideSign) {
        const nu = 16;
        const nv = 22;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];
        const sgn = sideSign >= 0 ? 1 : -1;

        for (let i = 0; i < nu; i++) {
            const v = i / (nu - 1);
            const y = lerpNum(0.036, -0.072, v);
            const rOuter = lerpNum(0.066, 0.056, v) * (1.0 - 0.08 * Math.pow(v - 0.4, 2));

            for (let j = 0; j < nv; j++) {
                const u = j / (nv - 1);
                const ang = sgn * lerpNum(-1.15, 1.15, u);
                const rib = 0.0022 * Math.sin(v * 22.0 + u * 6.0);

                const x = sgn * Math.cos(ang * 0.65) * (rOuter + rib) * 0.85;
                const z = Math.sin(ang) * (rOuter + rib) * 0.92;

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
        return trackGeo(geoBucket, geo);
    }

    function createFmaSideRailGeo(ThreeMod, geoBucket, sideSign) {
        const sgn = sideSign >= 0 ? 1 : -1;
        const pts = [];
        const steps = 14;
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            const ang = lerpNum(-0.62, 0.58, t);
            const y = 0.032 + 0.014 * Math.sin(t * Math.PI);
            const x = sgn * (0.146 * Math.cos(ang * 0.35));
            const z = 0.012 + 0.148 * Math.sin(ang);
            pts.push(new ThreeMod.Vector3(x, y, z));
        }
        const curve = new ThreeMod.CatmullRomCurve3(pts);
        const geo = new ThreeMod.TubeGeometry(curve, 16, 0.011, 8, false);
        geo.scale(0.85, 1.25, 1.0);
        return trackGeo(geoBucket, geo);
    }

    function createSculptedCombatBootGeo(ThreeMod, geoBucket) {
        const nu = 28;
        const nv = 32;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const s = i / (nu - 1);
            const zCenter = lerpNum(0.068, -0.172, s);

            const heelRound = Math.sin(clampNum(s / 0.22, 0, 1) * Math.PI * 0.5);
            const toeRound = Math.cos(clampNum((s - 0.68) / 0.32, 0, 1) * Math.PI * 0.5);
            const archDip = 1.0 - 0.08 * Math.exp(-Math.pow((s - 0.42) / 0.14, 2));
            const halfW = 0.052 * (0.45 + 0.55 * heelRound) * toeRound * archDip;

            const collarHeight = lerpNum(0.088, 0.036, smoothstepNum(0.12, 0.72, s));
            const toeCapLift = 0.008 * Math.sin(clampNum((s - 0.55) / 0.45, 0, 1) * Math.PI);
            const topY = collarHeight + toeCapLift;
            const botY = -0.036 + 0.005 * Math.exp(-Math.pow((s - 0.42) / 0.15, 2));

            for (let j = 0; j < nv; j++) {
                const u = j / nv;
                const th = u * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);

                const yMid = (topY + botY) * 0.5;
                const yHalf = Math.max(0.008, (topY - botY) * 0.5);

                const instepRidge = (sinT > 0 ? Math.pow(sinT, 1.35) * 0.011 * (1.0 - 0.4 * Math.abs(s - 0.48)) : 0);
                const sideBulge = Math.abs(cosT) * 0.004 * Math.sin(s * Math.PI);
                const crease = 0.0014 * Math.sin(s * 34.0 + cosT * 5.0);

                const x = (halfW + sideBulge + crease) * cosT;
                const y = yMid + sinT * yHalf + instepRidge;
                const z = zCenter + (s < 0.12 ? (0.12 - s) * 0.08 * Math.max(0, sinT) : 0);

                const vIdx = i * nv + j;
                positions[vIdx * 3] = x;
                positions[vIdx * 3 + 1] = y;
                positions[vIdx * 3 + 2] = z;

                uvs[vIdx * 2] = u;
                uvs[vIdx * 2 + 1] = s;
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

        const frontCenterIdx = nu * nv;
        const backCenterIdx = nu * nv + 1;
        const posArr = new Float32Array((nu * nv + 2) * 3);
        posArr.set(positions);
        posArr[frontCenterIdx * 3] = 0;
        posArr[frontCenterIdx * 3 + 1] = -0.012;
        posArr[frontCenterIdx * 3 + 2] = -0.172;

        posArr[backCenterIdx * 3] = 0;
        posArr[backCenterIdx * 3 + 1] = 0.022;
        posArr[backCenterIdx * 3 + 2] = 0.068;

        const uvArr = new Float32Array((nu * nv + 2) * 2);
        uvArr.set(uvs);

        for (let j = 0; j < nv; j++) {
            const jn = (j + 1) % nv;
            const fA = (nu - 1) * nv + j;
            const fB = (nu - 1) * nv + jn;
            indices.push(frontCenterIdx, fA, fB);

            const bA = j;
            const bB = jn;
            indices.push(backCenterIdx, bB, bA);
        }

        const geo = new ThreeMod.BufferGeometry();
        geo.setAttribute('position', new ThreeMod.BufferAttribute(posArr, 3));
        geo.setAttribute('uv', new ThreeMod.BufferAttribute(uvArr, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return trackGeo(geoBucket, geo);
    }

    function createBootSoleContourGeo(ThreeMod, geoBucket, scaleW, extraThickness) {
        const shape = new ThreeMod.Shape();
        const w = 0.054 * (scaleW || 1.0);
        const zBack = 0.066;
        const zMid = -0.042;
        const zFront = -0.168;

        shape.moveTo(0, -zBack - w * 0.85);
        shape.bezierCurveTo(w * 0.92, -zBack - w * 0.85, w, -zBack - w * 0.15, w * 0.86, -zMid);
        shape.bezierCurveTo(w * 0.98, -lerpNum(zMid, zFront, 0.55), w * 0.92, -zFront + w * 0.55, 0, -zFront + w * 0.95);
        shape.bezierCurveTo(-w * 0.92, -zFront + w * 0.55, -w * 0.98, -lerpNum(zMid, zFront, 0.55), -w * 0.86, -zMid);
        shape.bezierCurveTo(-w, -zBack - w * 0.15, -w * 0.92, -zBack - w * 0.85, 0, -zBack - w * 0.85);

        const geo = new ThreeMod.ExtrudeGeometry(shape, {
            depth: extraThickness || 0.012,
            bevelEnabled: true,
            bevelSegments: 2,
            steps: 1,
            bevelSize: 0.003,
            bevelThickness: 0.003,
            curveSegments: 18
        });
        geo.rotateX(-Math.PI / 2);
        geo.computeVertexNormals();
        return trackGeo(geoBucket, geo);
    }

    function createSmoothJointTransitionGeo(ThreeMod, geoBucket, radiusBase, length, seedOffset) {
        const nu = 18;
        const nv = 24;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];
        const sBase = 5200 + (seedOffset || 0) * 97;

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const y = (t - 0.5) * length;
            const pinch = 1.0 - 0.07 * Math.sin(t * Math.PI);
            const r = radiusBase * pinch;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);
                const fold = 0.0022 * Math.sin(t * 24.0 + th * 3.0 + (seedOffset || 0))
                    + (fbm2D(cosT * 2.0 + 1.0, t * 4.0, sBase, 2) - 0.5) * 0.003;

                const vIdx = i * nv + j;
                positions[vIdx * 3] = (r + fold) * cosT;
                positions[vIdx * 3 + 1] = y;
                positions[vIdx * 3 + 2] = (r * 0.92 + fold) * sinT;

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
        return trackGeo(geoBucket, geo);
    }

    function createWrinkledTorsoGeo(ThreeMod, geoBucket) {
        const nu = 44;
        const nv = 48;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const yPos = (t - 0.5) * 0.66;

            const waistPinch = 1.0 - 0.10 * Math.exp(-Math.pow((t - 0.32) / 0.15, 2));
            const chestExpand = 1.0 + 0.18 * Math.exp(-Math.pow((t - 0.72) / 0.18, 2));
            const shoulderTaper = t > 0.84 ? lerpNum(1.0, 0.58, (t - 0.84) / 0.16) : 1.0;

            const rxBase = 0.206 * waistPinch * chestExpand * shoulderTaper;
            const rzBase = 0.152 * waistPinch * (1.0 + 0.15 * Math.sin(t * Math.PI)) * shoulderTaper;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);

                const pecSculpt = (sinT < -0.18 && t > 0.52 && t < 0.86)
                    ? 0.012 * Math.cos(cosT * 1.55) * Math.sin(((t - 0.52) / 0.34) * Math.PI)
                    : 0;

                const waistCrease = Math.exp(-Math.pow((t - 0.26) / 0.14, 2))
                    * (0.007 * Math.sin(th * 6.0 + t * 22.0) + 0.005 * Math.cos(th * 9.0 - t * 14.0));
                const sideFold = Math.abs(cosT) * (0.005 * Math.sin(t * 34.0 + th * 3.0));
                const asymNoise = (fbm2D(cosT * 2.4 + 2.0, t * 5.2, 1103, 3) - 0.5) * 0.008;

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
        return trackGeo(geoBucket, geo);
    }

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
        return trackGeo(geoBucket, geo);
    }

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
        return trackGeo(geoBucket, geo);
    }

    function createSculptedPalmGeo(ThreeMod, geoBucket) {
        const nu = 16;
        const nv = 20;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const v = i / (nu - 1);
            const zPos = -v * 0.082;
            const widthCurve = 0.038 + 0.008 * Math.sin(v * Math.PI * 0.85) - 0.004 * Math.pow(v, 2);
            const thickCurve = lerpNum(0.022, 0.017, v) * (1.0 + 0.12 * Math.sin(v * Math.PI));

            for (let j = 0; j < nv; j++) {
                const u = j / (nv - 1);
                const th = u * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);

                const dorsalArch = sinT > 0 ? Math.pow(sinT, 1.2) * thickCurve : -Math.pow(-sinT, 1.3) * thickCurve * 0.72;
                const crease = 0.0012 * Math.sin(v * 24.0 + cosT * 4.0);

                const vIdx = i * nv + j;
                positions[vIdx * 3] = cosT * widthCurve;
                positions[vIdx * 3 + 1] = dorsalArch + crease;
                positions[vIdx * 3 + 2] = zPos;

                uvs[vIdx * 2] = u;
                uvs[vIdx * 2 + 1] = v;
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
        return trackGeo(geoBucket, geo);
    }

    function createFingerSegmentGeo(ThreeMod, geoBucket, len, rStart, rEnd) {
        const nu = 10;
        const nv = 14;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const zPos = -t * len;
            const taper = lerpNum(rStart, rEnd, t) * (1.0 + 0.08 * Math.sin(t * Math.PI));

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);
                const vIdx = i * nv + j;
                positions[vIdx * 3] = taper * cosT;
                positions[vIdx * 3 + 1] = taper * 0.9 * sinT;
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
                indices.push(a, d, b, b, d, c);
            }
        }

        const geo = new ThreeMod.BufferGeometry();
        geo.setAttribute('position', new ThreeMod.BufferAttribute(positions, 3));
        geo.setAttribute('uv', new ThreeMod.BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        return trackGeo(geoBucket, geo);
    }

    function createEnemyGeometriesBundle(ThreeMod, geoBucket) {
        const torsoGeo = createWrinkledTorsoGeo(ThreeMod, geoBucket);
        const wrapVestGeo = createWrapAroundVestGeo(ThreeMod, geoBucket);

        const lShoulderPauldronGeo = createContouredShoulderPauldronGeo(ThreeMod, geoBucket, -1);
        const rShoulderPauldronGeo = createContouredShoulderPauldronGeo(ThreeMod, geoBucket, 1);

        const lFmaRailGeo = createFmaSideRailGeo(ThreeMod, geoBucket, -1);
        const rFmaRailGeo = createFmaSideRailGeo(ThreeMod, geoBucket, 1);

        const lUpperArmGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.25, 0.064, 0.058, 0.053, 0.049, 1);
        const rUpperArmGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.25, 0.063, 0.057, 0.052, 0.048, 2);
        const lForearmGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.23, 0.053, 0.048, 0.041, 0.037, 3);
        const rForearmGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.23, 0.052, 0.047, 0.040, 0.036, 4);

        const lThighGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.37, 0.090, 0.082, 0.074, 0.068, 5);
        const rThighGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.37, 0.089, 0.081, 0.073, 0.067, 6);
        const lShinGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.33, 0.069, 0.064, 0.051, 0.048, 7);
        const rShinGeo = createWrinkledLimbGeo(ThreeMod, geoBucket, 0.33, 0.068, 0.063, 0.050, 0.047, 8);

        const elbowTransitionGeo = createSmoothJointTransitionGeo(ThreeMod, geoBucket, 0.049, 0.065, 11);
        const kneeTransitionGeo = createSmoothJointTransitionGeo(ThreeMod, geoBucket, 0.065, 0.085, 23);

        const elbowCapGeo = createCurvedArmorPlateGeo(ThreeMod, geoBucket, 0.058, 0.056, 0.052, Math.PI * 0.68, Math.PI, 0.0015);
        const kneeCapGeo = createCurvedArmorPlateGeo(ThreeMod, geoBucket, 0.092, 0.098, 0.072, Math.PI * 0.72, Math.PI, 0.002);

        const groinApronGeo = createCurvedArmorPlateGeo(ThreeMod, geoBucket, 0.17, 0.13, 0.165, Math.PI * 0.46, Math.PI, 0.004);

        const bootBodyGeo = createSculptedCombatBootGeo(ThreeMod, geoBucket);
        const bootMidsoleGeo = createBootSoleContourGeo(ThreeMod, geoBucket, 1.0, 0.011);
        const bootOutsoleGeo = createBootSoleContourGeo(ThreeMod, geoBucket, 1.04, 0.010);
        const bootHeelCupGeo = createCurvedArmorPlateGeo(ThreeMod, geoBucket, 0.084, 0.058, 0.054, Math.PI * 0.85, 0, 0.0015);
        const bootTongueGeo = trackGeo(geoBucket, new ThreeMod.BoxGeometry(0.054, 0.056, 0.014));
        const bootLaceGeo = trackGeo(geoBucket, new ThreeMod.BoxGeometry(0.048, 0.006, 0.010));

        const palmGeo = createSculptedPalmGeo(ThreeMod, geoBucket);
        const fingerSegGeo = createFingerSegmentGeo(ThreeMod, geoBucket, 0.021, 0.0084, 0.0070);
        const thumbSegGeo = createFingerSegmentGeo(ThreeMod, geoBucket, 0.019, 0.0098, 0.0082);

        const hgGeo = trackGeo(geoBucket, new ThreeMod.CylinderGeometry(0.03, 0.03, 0.34, 6));
        hgGeo.rotateX(Math.PI / 2);
        hgGeo.rotateZ(Math.PI / 6);

        const barrelGeo = trackGeo(geoBucket, new ThreeMod.CylinderGeometry(0.01, 0.012, 0.14, 14));
        barrelGeo.rotateX(Math.PI / 2);

        const flashHiderGeo = trackGeo(geoBucket, new ThreeMod.CylinderGeometry(0.014, 0.014, 0.038, 12));
        flashHiderGeo.rotateX(Math.PI / 2);

        const bufferTubeGeo = trackGeo(geoBucket, new ThreeMod.CylinderGeometry(0.014, 0.014, 0.18, 12));
        bufferTubeGeo.rotateX(Math.PI / 2);

        return {
            torsoGeo: torsoGeo,
            wrapVestGeo: wrapVestGeo,
            lShoulderPauldronGeo: lShoulderPauldronGeo,
            rShoulderPauldronGeo: rShoulderPauldronGeo,
            lFmaRailGeo: lFmaRailGeo,
            rFmaRailGeo: rFmaRailGeo,
            lUpperArmGeo: lUpperArmGeo,
            rUpperArmGeo: rUpperArmGeo,
            lForearmGeo: lForearmGeo,
            rForearmGeo: rForearmGeo,
            lThighGeo: lThighGeo,
            rThighGeo: rThighGeo,
            lShinGeo: lShinGeo,
            rShinGeo: rShinGeo,
            elbowTransitionGeo: elbowTransitionGeo,
            kneeTransitionGeo: kneeTransitionGeo,
            elbowCapGeo: elbowCapGeo,
            kneeCapGeo: kneeCapGeo,
            groinApronGeo: groinApronGeo,
            bootBodyGeo: bootBodyGeo,
            bootMidsoleGeo: bootMidsoleGeo,
            bootOutsoleGeo: bootOutsoleGeo,
            bootHeelCupGeo: bootHeelCupGeo,
            bootTongueGeo: bootTongueGeo,
            bootLaceGeo: bootLaceGeo,
            palmGeo: palmGeo,
            fingerSegGeo: fingerSegGeo,
            thumbSegGeo: thumbSegGeo,
            hgGeo: hgGeo,
            barrelGeo: barrelGeo,
            flashHiderGeo: flashHiderGeo,
            bufferTubeGeo: bufferTubeGeo
        };
    }

    function buildCompleteCombatBoot(ThreeMod, shinGroup, g, m) {
        const bootRoot = new ThreeMod.Group();
        bootRoot.position.set(0, -0.34, 0);

        const outsole = new ThreeMod.Mesh(g.bootOutsoleGeo, m.bootSole);
        outsole.position.set(0, -0.046, 0);
        outsole.castShadow = true;
        outsole.receiveShadow = true;
        bootRoot.add(outsole);

        const midsole = new ThreeMod.Mesh(g.bootMidsoleGeo, m.bootMidsole);
        midsole.position.set(0, -0.035, 0);
        midsole.castShadow = true;
        bootRoot.add(midsole);

        const bootBody = new ThreeMod.Mesh(g.bootBodyGeo, m.bootUpper);
        bootBody.position.set(0, 0, 0);
        bootBody.castShadow = true;
        bootBody.receiveShadow = true;
        bootRoot.add(bootBody);

        const heelCup = new ThreeMod.Mesh(g.bootHeelCupGeo, m.bootToe);
        heelCup.position.set(0, 0.008, 0.012);
        heelCup.castShadow = true;
        bootRoot.add(heelCup);

        const tongue = new ThreeMod.Mesh(g.bootTongueGeo, m.bootToe);
        tongue.position.set(0, 0.024, -0.062);
        tongue.rotation.x = 0.28;
        bootRoot.add(tongue);

        for (let l = 0; l < 4; l++) {
            const lace = new ThreeMod.Mesh(g.bootLaceGeo, m.bootLace);
            lace.position.set(0, 0.004 + l * 0.012, -0.105 + l * 0.014);
            lace.rotation.x = 0.24;
            bootRoot.add(lace);
        }

        shinGroup.add(bootRoot);
        return bootRoot;
    }

    function buildSculptedHand(ThreeMod, parentGroup, sideSign, geos, mats, gripCurl) {
        const handGroup = new ThreeMod.Group();
        handGroup.scale.set(1.06, 1.06, 1.06);
        parentGroup.add(handGroup);

        const cuffBand = new ThreeMod.Mesh(
            new ThreeMod.CylinderGeometry(0.036, 0.038, 0.016, 16),
            mats.gloveDark
        );
        cuffBand.position.set(0, 0, 0);
        handGroup.add(cuffBand);

        const palmMesh = new ThreeMod.Mesh(geos.palmGeo, mats.gloveDark);
        palmMesh.position.set(0, -0.006, -0.01);
        palmMesh.rotation.x = -0.12;
        palmMesh.castShadow = true;
        handGroup.add(palmMesh);

        const curl = typeof gripCurl === 'number' ? gripCurl : 0.85;
        const fingerLengths = [0.88, 1.0, 0.94, 0.78];

        for (let i = 0; i < 4; i++) {
            const xOff = (-1.5 + i) * 0.016;
            const lenScale = fingerLengths[i];

            const knucklePlate = new ThreeMod.Mesh(
                new ThreeMod.BoxGeometry(0.014, 0.007, 0.014),
                mats.gloveArmor
            );
            knucklePlate.position.set(xOff, 0.003, -0.086);
            knucklePlate.rotation.x = -0.18;
            handGroup.add(knucklePlate);

            const fRoot = new ThreeMod.Group();
            fRoot.position.set(xOff, -0.006, -0.09);
            fRoot.rotation.x = curl * 0.72;
            handGroup.add(fRoot);

            const seg1 = new ThreeMod.Mesh(geos.fingerSegGeo, mats.gloveDark);
            seg1.scale.set(1, 1, lenScale);
            seg1.castShadow = true;
            fRoot.add(seg1);

            const j2 = new ThreeMod.Group();
            j2.position.set(0, 0, -0.021 * lenScale);
            j2.rotation.x = curl * 0.68;
            fRoot.add(j2);

            const seg2 = new ThreeMod.Mesh(geos.fingerSegGeo, mats.gloveDark);
            seg2.scale.set(0.92, 0.92, lenScale * 0.85);
            seg2.castShadow = true;
            j2.add(seg2);

            const j3 = new ThreeMod.Group();
            j3.position.set(0, 0, -0.018 * lenScale);
            j3.rotation.x = curl * 0.45;
            j2.add(j3);

            const seg3 = new ThreeMod.Mesh(geos.fingerSegGeo, mats.gloveArmor);
            seg3.scale.set(0.84, 0.84, lenScale * 0.65);
            j3.add(seg3);
        }

        const thumbPivot = new ThreeMod.Group();
        thumbPivot.position.set(sideSign * 0.034, -0.005, -0.04);
        thumbPivot.rotation.set(0.28, sideSign * -0.52, sideSign * 0.22);
        handGroup.add(thumbPivot);

        const thumb1 = new ThreeMod.Mesh(geos.thumbSegGeo, mats.gloveArmor);
        thumb1.castShadow = true;
        thumbPivot.add(thumb1);

        const thumb2Group = new ThreeMod.Group();
        thumb2Group.position.set(0, 0, -0.019);
        thumb2Group.rotation.x = 0.45;
        thumbPivot.add(thumb2Group);

        const thumb2 = new ThreeMod.Mesh(geos.thumbSegGeo, mats.gloveDark);
        thumb2.scale.set(0.88, 0.88, 0.85);
        thumb2Group.add(thumb2);

        return handGroup;
    }

    function buildEnemyM4UrgiRifle(THREE, m, g) {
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

        const handguard = new THREE.Mesh(g.hgGeo, m.m4SandRail);
        handguard.scale.set(1.06, 0.96, 1.0);
        handguard.position.set(0, 0.01, -0.315);
        handguard.castShadow = true;
        rifleGroup.add(handguard);

        const topRail = new THREE.Mesh(
            new THREE.BoxGeometry(0.024, 0.008, 0.33),
            m.m4Barrel
        );
        topRail.position.set(0, 0.039, -0.315);
        rifleGroup.add(topRail);

        const sideRailR = new THREE.Mesh(
            new THREE.BoxGeometry(0.008, 0.014, 0.26),
            m.m4Barrel
        );
        sideRailR.position.set(0.031, 0.012, -0.32);
        rifleGroup.add(sideRailR);

        const sideRailL = new THREE.Mesh(
            new THREE.BoxGeometry(0.008, 0.014, 0.26),
            m.m4Barrel
        );
        sideRailL.position.set(-0.031, 0.012, -0.32);
        rifleGroup.add(sideRailL);

        const barrel = new THREE.Mesh(g.barrelGeo, m.m4Barrel);
        barrel.position.set(0, 0.012, -0.52);
        rifleGroup.add(barrel);

        const flashHider = new THREE.Mesh(g.flashHiderGeo, m.m4Receiver);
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

        const bufferTube = new THREE.Mesh(g.bufferTubeGeo, m.m4Receiver);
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

    function rUpperLocalScale(targetLen, baseLen) {
        if (!baseLen || baseLen <= 1e-5) return 1;
        return clampNum(targetLen / baseLen, 0.65, 1.45);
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
            this.velocity = { x: 0, y: 0, z: 0 };
            this.moveSpeed = 0;
            this.yaw = spawnPos && typeof spawnPos.yaw === 'number' ? spawnPos.yaw : 0;

            this.alive = true;
            this.isCrouching = false;
            this.isSliding = false;
            this.isPeeking = false;
            this.peekSide = 1;
            this.nvgDeployed = false;
            this._peekBlend = 0;
            this._nvgBlend = 0;
            this._hitFlashTimer = 0;
            this._deathTimer = 0;
            this._flashTargets = [];

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = 'EnemySoldier_' + this.id;
            this.rootGroup.scale.set(1.08, 1.08, 1.08);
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

            // --- 1. 褶皺軀幹、前後相連戰術背心、雙肩寬帶、MOLLE 織帶與一體化戰術腰掛 ---
            this.torsoMesh = new THREE.Mesh(g.torsoGeo, m.uniform);
            this.torsoMesh.position.set(0, 1.13, 0);
            this.torsoMesh.castShadow = true;
            this.torsoMesh.receiveShadow = true;
            this.bodyPivot.add(this.torsoMesh);

            const wrapVest = new THREE.Mesh(g.wrapVestGeo, m.vestShell);
            wrapVest.position.set(0, 1.16, 0);
            wrapVest.castShadow = true;
            wrapVest.receiveShadow = true;
            this.bodyPivot.add(wrapVest);

            for (const yEdge of [0.92, 1.40]) {
                const vestTrim = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.214, 0.214, 0.016, 28, 1, true),
                    m.vestWebbing
                );
                vestTrim.scale.set(1.01, 1.0, 0.82);
                vestTrim.position.set(0, yEdge, 0);
                this.bodyPivot.add(vestTrim);
            }

            const neckMesh = new THREE.Mesh(
                new THREE.CylinderGeometry(0.074, 0.092, 0.13, 18),
                m.balaclava
            );
            neckMesh.position.set(0, 1.44, 0.005);
            this.bodyPivot.add(neckMesh);

            for (let c = 0; c < 3; c++) {
                const foldRing = new THREE.Mesh(
                    new THREE.TorusGeometry(0.095 - c * 0.004, 0.011, 10, 22).rotateX(Math.PI / 2),
                    c === 0 ? m.vestWebbing : m.balaclava
                );
                foldRing.position.set(0, 1.41 + c * 0.016, 0.004);
                foldRing.rotation.z = (c - 1) * 0.04;
                this.bodyPivot.add(foldRing);
            }

            for (let row = 0; row < 4; row++) {
                const molleFront = new THREE.Mesh(
                    new THREE.BoxGeometry(0.26, 0.011, 0.012),
                    m.vestWebbing
                );
                molleFront.position.set(0, 1.12 + row * 0.036, -0.184);
                this.bodyPivot.add(molleFront);

                const molleBack = new THREE.Mesh(
                    new THREE.BoxGeometry(0.26, 0.011, 0.012),
                    m.vestWebbing
                );
                molleBack.position.set(0, 1.12 + row * 0.036, 0.184);
                this.bodyPivot.add(molleBack);
            }

            const adminPouch = new THREE.Mesh(
                new THREE.BoxGeometry(0.118, 0.105, 0.026),
                m.pouchTan
            );
            adminPouch.position.set(0, 1.285, -0.188);
            this.bodyPivot.add(adminPouch);

            const unitPatch = new THREE.Mesh(
                new THREE.CylinderGeometry(0.036, 0.036, 0.008, 20).rotateX(Math.PI / 2),
                m.pouchDark
            );
            unitPatch.position.set(0, 1.285, -0.203);
            this.bodyPivot.add(unitPatch);

            const patchRing = new THREE.Mesh(
                new THREE.TorusGeometry(0.034, 0.004, 8, 20),
                m.armorTan
            );
            patchRing.position.set(0, 1.285, -0.207);
            this.bodyPivot.add(patchRing);

            for (const side of [-1, 1]) {
                const shoulderStrap = new THREE.Mesh(
                    new THREE.BoxGeometry(0.066, 0.022, 0.34),
                    m.vestWebbing
                );
                shoulderStrap.position.set(side * 0.116, 1.402, 0.0);
                shoulderStrap.rotation.z = side * 0.14;
                this.bodyPivot.add(shoulderStrap);

                const quickBuckle = new THREE.Mesh(
                    new THREE.BoxGeometry(0.068, 0.026, 0.042),
                    m.armorTan
                );
                quickBuckle.position.set(side * 0.116, 1.396, -0.095);
                quickBuckle.rotation.z = side * 0.14;
                this.bodyPivot.add(quickBuckle);

                const sidePouch = new THREE.Mesh(
                    new THREE.BoxGeometry(0.034, 0.126, 0.064),
                    side > 0 ? m.pouchTan : m.pouchDark
                );
                sidePouch.position.set(side * 0.216, 1.135, -0.024);
                sidePouch.rotation.y = side * 0.25;
                this.bodyPivot.add(sidePouch);
            }

            const chestOffsets = [-0.148, -0.050, 0.050, 0.148];
            for (let i = 0; i < chestOffsets.length; i++) {
                const xOff = chestOffsets[i];
                const magPouch = new THREE.Mesh(
                    new THREE.BoxGeometry(0.042, 0.116, 0.032),
                    i === 1 ? m.pouchTan : m.pouchDark
                );
                magPouch.position.set(xOff, 1.125, -0.186);
                magPouch.castShadow = true;
                this.bodyPivot.add(magPouch);

                const strap = new THREE.Mesh(
                    new THREE.BoxGeometry(0.044, 0.016, 0.035),
                    m.armorTan
                );
                strap.position.set(xOff, 1.168, -0.186);
                this.bodyPivot.add(strap);
            }

            const groinApron = new THREE.Mesh(g.groinApronGeo, m.armorTan);
            groinApron.position.set(0, 0.885, -0.015);
            groinApron.rotation.x = 0.22;
            groinApron.castShadow = true;
            this.bodyPivot.add(groinApron);

            const beltGeo = new THREE.CylinderGeometry(0.194, 0.188, 0.082, 28);
            beltGeo.scale(1.08, 1.0, 0.80);
            const beltMesh = new THREE.Mesh(beltGeo, m.pouchDark);
            beltMesh.position.set(0, 0.84, 0);
            beltMesh.castShadow = true;
            this.bodyPivot.add(beltMesh);

            const beltWebbing = new THREE.Mesh(
                new THREE.CylinderGeometry(0.197, 0.197, 0.024, 28),
                m.armorTan
            );
            beltWebbing.scale.set(1.08, 1.0, 0.80);
            beltWebbing.position.set(0, 0.84, 0);
            this.bodyPivot.add(beltWebbing);

            const beltBuckle = new THREE.Mesh(
                new THREE.BoxGeometry(0.062, 0.058, 0.020),
                m.railBlack
            );
            beltBuckle.position.set(0, 0.84, -0.162);
            this.bodyPivot.add(beltBuckle);

            const beltPouches = [
                { x: -0.168, z: -0.122, w: 0.052, h: 0.106, d: 0.042, rotY: 0.36, mat: m.pouchTan },
                { x: -0.086, z: -0.156, w: 0.046, h: 0.100, d: 0.038, rotY: 0.14, mat: m.pouchDark },
                { x: 0.094, z: -0.154, w: 0.048, h: 0.104, d: 0.040, rotY: -0.18, mat: m.armorTan },
                { x: 0.178, z: -0.110, w: 0.054, h: 0.110, d: 0.044, rotY: -0.44, mat: m.pouchDark },
                { x: 0.0, z: 0.166, w: 0.14, h: 0.096, d: 0.038, rotY: 0, mat: m.pouchDark }
            ];
            for (let bIdx = 0; bIdx < beltPouches.length; bIdx++) {
                const bp = beltPouches[bIdx];
                const bGroup = new THREE.Group();
                bGroup.position.set(bp.x, 0.822, bp.z);
                bGroup.rotation.set(0.03, bp.rotY, (bIdx % 2 === 0 ? 0.02 : -0.02));
                this.bodyPivot.add(bGroup);

                const bMesh = new THREE.Mesh(
                    new THREE.BoxGeometry(bp.w, bp.h, bp.d),
                    bp.mat
                );
                bMesh.castShadow = true;
                bGroup.add(bMesh);

                const beltLoop = new THREE.Mesh(
                    new THREE.BoxGeometry(bp.w * 1.06, 0.036, bp.d * 1.12),
                    m.armorTan
                );
                beltLoop.position.set(0, 0.02, 0);
                bGroup.add(beltLoop);

                const flap = new THREE.Mesh(
                    new THREE.BoxGeometry(bp.w * 1.04, 0.022, bp.d * 1.08),
                    m.vestWebbing
                );
                flap.position.set(0, bp.h * 0.42, 0);
                bGroup.add(flap);
            }

            // --- 2. FMA 戰術頭盔全配件 ---
            this.headGroup = new THREE.Group();
            this.headGroup.position.set(0, SOLDIER_SPECS.headCenterY, 0);
            this.bodyPivot.add(this.headGroup);

            const skullGeo = new THREE.SphereGeometry(0.128, 24, 20);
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

            const helmetGeo = new THREE.SphereGeometry(0.150, 26, 20, 0, Math.PI * 2, 0, Math.PI * 0.66);
            helmetGeo.scale(0.97, 1.06, 1.13);
            const helmetMesh = new THREE.Mesh(helmetGeo, m.helmet);
            helmetMesh.position.set(0, 0.024, 0.012);
            helmetMesh.castShadow = true;
            this.headGroup.add(helmetMesh);

            const helmetRim = new THREE.Mesh(
                new THREE.TorusGeometry(0.138, 0.011, 10, 26).rotateX(Math.PI / 2),
                m.helmetTan
            );
            helmetRim.scale.set(0.97, 1.13, 1.0);
            helmetRim.position.set(0, 0.014, 0.012);
            this.headGroup.add(helmetRim);

            const topVelcro = new THREE.Mesh(
                new THREE.BoxGeometry(0.094, 0.012, 0.118),
                m.armorTan
            );
            topVelcro.position.set(0, 0.172, 0.012);
            topVelcro.rotation.x = 0.06;
            this.headGroup.add(topVelcro);

            const iffBeacon = new THREE.Mesh(
                new THREE.BoxGeometry(0.036, 0.016, 0.052),
                m.railBlack
            );
            iffBeacon.position.set(0, 0.181, 0.038);
            this.headGroup.add(iffBeacon);

            const batteryPack = new THREE.Mesh(
                new THREE.BoxGeometry(0.088, 0.056, 0.032),
                m.railBlack
            );
            batteryPack.position.set(0, 0.072, 0.168);
            batteryPack.rotation.x = -0.14;
            this.headGroup.add(batteryPack);

            const batteryLatch = new THREE.Mesh(
                new THREE.BoxGeometry(0.054, 0.016, 0.012),
                m.armorTan
            );
            batteryLatch.position.set(0, 0.096, 0.182);
            this.headGroup.add(batteryLatch);

            const wireCurve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(0.038, 0.072, 0.168),
                new THREE.Vector3(0.125, 0.085, 0.115),
                new THREE.Vector3(0.148, 0.092, 0.005),
                new THREE.Vector3(0.115, 0.088, -0.115),
                new THREE.Vector3(0.028, 0.086, -0.155)
            ]);
            const wireGeo = new THREE.TubeGeometry(wireCurve, 22, 0.0042, 6, false);
            const wireMesh = new THREE.Mesh(wireGeo, m.cableDark);
            this.headGroup.add(wireMesh);

            const goggleFrame = new THREE.Mesh(
                new THREE.BoxGeometry(0.218, 0.054, 0.030),
                m.goggleFrame
            );
            goggleFrame.position.set(0, 0.012, -0.130);
            this.headGroup.add(goggleFrame);

            const goggleLens = new THREE.Mesh(
                new THREE.BoxGeometry(0.196, 0.038, 0.012),
                m.goggleAmber
            );
            goggleLens.position.set(0, 0.012, -0.146);
            this.headGroup.add(goggleLens);

            const nvgMount = new THREE.Mesh(
                new THREE.BoxGeometry(0.062, 0.050, 0.032),
                m.railBlack
            );
            nvgMount.position.set(0, 0.074, -0.148);
            nvgMount.rotation.x = -0.18;
            this.headGroup.add(nvgMount);

            this.nvgPivot = new THREE.Group();
            this.nvgPivot.position.set(0, 0.090, -0.158);
            this.nvgPivot.rotation.x = -0.78;
            this.headGroup.add(this.nvgPivot);

            const nvgBridge = new THREE.Mesh(
                new THREE.BoxGeometry(0.092, 0.024, 0.036),
                m.nvgHousing
            );
            this.nvgPivot.add(nvgBridge);

            const nvgKnob = new THREE.Mesh(
                new THREE.CylinderGeometry(0.011, 0.011, 0.014, 12).rotateX(Math.PI / 2),
                m.nvgAccent
            );
            nvgKnob.position.set(0, 0.004, -0.022);
            this.nvgPivot.add(nvgKnob);

            for (const side of [-1, 1]) {
                const tube = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.022, 0.024, 0.078, 16).rotateX(Math.PI / 2),
                    m.nvgHousing
                );
                tube.position.set(side * 0.034, -0.004, -0.044);
                this.nvgPivot.add(tube);

                const focusRing = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.025, 0.025, 0.012, 16).rotateX(Math.PI / 2),
                    m.nvgAccent
                );
                focusRing.position.set(side * 0.034, -0.004, -0.068);
                this.nvgPivot.add(focusRing);

                const lens = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.018, 0.018, 0.010, 16).rotateX(Math.PI / 2),
                    m.nvgOptic
                );
                lens.position.set(side * 0.034, -0.004, -0.084);
                this.nvgPivot.add(lens);

                const fmaRail = new THREE.Mesh(
                    side > 0 ? g.rFmaRailGeo : g.lFmaRailGeo,
                    m.railBlack
                );
                this.headGroup.add(fmaRail);

                const earCup = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.046, 0.046, 0.026, 18).rotateZ(Math.PI / 2),
                    m.armorOlive
                );
                earCup.position.set(side * 0.132, -0.014, 0.012);
                this.headGroup.add(earCup);

                const earPadRing = new THREE.Mesh(
                    new THREE.TorusGeometry(0.042, 0.006, 8, 18).rotateY(Math.PI / 2),
                    m.railBlack
                );
                earPadRing.position.set(side * 0.145, -0.014, 0.012);
                this.headGroup.add(earPadRing);
            }

            const lightMount = new THREE.Mesh(
                new THREE.BoxGeometry(0.024, 0.022, 0.034),
                m.railBlack
            );
            lightMount.position.set(0.154, 0.036, -0.022);
            this.headGroup.add(lightMount);

            const torchBody = new THREE.Mesh(
                new THREE.CylinderGeometry(0.013, 0.012, 0.072, 12).rotateX(Math.PI / 2),
                m.nvgAccent
            );
            torchBody.position.set(0.164, 0.036, -0.042);
            this.headGroup.add(torchBody);

            const torchLens = new THREE.Mesh(
                new THREE.CylinderGeometry(0.011, 0.011, 0.006, 12).rotateX(Math.PI / 2),
                m.flashlightBeam
            );
            torchLens.position.set(0.164, 0.036, -0.079);
            this.headGroup.add(torchLens);

            const boomArm = new THREE.Mesh(
                new THREE.CylinderGeometry(0.004, 0.004, 0.11, 8).rotateZ(Math.PI / 2),
                m.cableDark
            );
            boomArm.position.set(-0.115, -0.056, -0.042);
            boomArm.rotation.y = 0.45;
            this.headGroup.add(boomArm);

            const commsCordCurve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(-0.132, -0.045, 0.015),
                new THREE.Vector3(-0.175, -0.14, 0.035),
                new THREE.Vector3(-0.195, -0.26, -0.015)
            ]);
            const commsCord = new THREE.Mesh(
                new THREE.TubeGeometry(commsCordCurve, 14, 0.0038, 6, false),
                m.cableDark
            );
            this.headGroup.add(commsCord);

            // --- 3. 武器、貼合肩甲與連續關節手臂 ---
            const rShoulderPos = new THREE.Vector3(0.228, 1.345, 0.015);
            const lShoulderPos = new THREE.Vector3(-0.228, 1.345, 0.015);
            const rUpperLen = 0.25;
            const rForeLen = 0.23;
            const lUpperLen = 0.25;
            const lForeLen = 0.23;

            this.weaponHoldGroup = new THREE.Group();
            this.weaponHoldGroup.position.set(0.225, 1.345, -0.225);
            this.weaponHoldGroup.rotation.set(0.01, -0.05, 0.02);
            this.bodyPivot.add(this.weaponHoldGroup);

            const m4Rifle = buildEnemyM4UrgiRifle(THREE, m, g);
            m4Rifle.position.set(0, 0, 0);
            this.weaponHoldGroup.add(m4Rifle);

            this.weaponHoldGroup.updateMatrixWorld(true);

            const rGripTarget = new THREE.Vector3(0.0, -0.072, -0.006);
            this.weaponHoldGroup.localToWorld(rGripTarget);
            this.bodyPivot.worldToLocal(rGripTarget);

            const lHandguardTarget = new THREE.Vector3(0.0, -0.018, -0.335);
            this.weaponHoldGroup.localToWorld(lHandguardTarget);
            this.bodyPivot.worldToLocal(lHandguardTarget);

            const rElbowPos = new THREE.Vector3(0.268, 1.155, -0.105);
            const lElbowPos = new THREE.Vector3(-0.145, 1.150, -0.205);

            this.rightArmPivot = new THREE.Group();
            this.rightArmPivot.name = 'RightArmPivot';
            this.rightArmPivot.position.copy(rShoulderPos);
            this.bodyPivot.add(this.rightArmPivot);

            const rPauldron = new THREE.Mesh(g.rShoulderPauldronGeo, m.vestShell);
            rPauldron.position.set(0.008, 0.012, 0);
            rPauldron.castShadow = true;
            this.rightArmPivot.add(rPauldron);

            const rElbowLocal = rElbowPos.clone().sub(rShoulderPos);
            const rUpperDir = rElbowLocal.clone().normalize();
            const rUpperQuat = new THREE.Quaternion().setFromUnitVectors(
                new THREE.Vector3(0, -1, 0),
                rUpperDir
            );

            const rUpperJoint = new THREE.Group();
            rUpperJoint.name = 'RightUpperJoint';
            rUpperJoint.quaternion.copy(rUpperQuat);
            this.rightArmPivot.add(rUpperJoint);

            const rUpperMesh = new THREE.Mesh(g.rUpperArmGeo, m.sleeve);
            rUpperMesh.scale.set(1, rUpperLocalScale(rElbowLocal.length(), rUpperLen), 1);
            rUpperMesh.castShadow = true;
            rUpperJoint.add(rUpperMesh);

            const rElbowJoint = new THREE.Group();
            rElbowJoint.name = 'RightElbowJoint';
            rElbowJoint.position.copy(rElbowLocal);
            this.rightArmPivot.add(rElbowJoint);

            const rElbowTrans = new THREE.Mesh(g.elbowTransitionGeo, m.sleeve);
            rElbowTrans.quaternion.copy(rUpperQuat);
            rElbowJoint.add(rElbowTrans);

            const rElbowCap = new THREE.Mesh(g.elbowCapGeo, m.armorTan);
            rElbowCap.quaternion.copy(rUpperQuat);
            rElbowJoint.add(rElbowCap);

            const rHandLocal = rGripTarget.clone().sub(rElbowPos);
            const rForeDir = rHandLocal.clone().normalize();
            const rForeQuat = new THREE.Quaternion().setFromUnitVectors(
                new THREE.Vector3(0, -1, 0),
                rForeDir
            );

            const rForearmJoint = new THREE.Group();
            rForearmJoint.name = 'RightForearmJoint';
            rForearmJoint.quaternion.copy(rForeQuat);
            rElbowJoint.add(rForearmJoint);

            const rForearmMesh = new THREE.Mesh(g.rForearmGeo, m.sleeve);
            rForearmMesh.scale.set(1, rUpperLocalScale(rHandLocal.length(), rForeLen), 1);
            rForearmMesh.castShadow = true;
            rForearmJoint.add(rForearmMesh);

            const rHandJoint = new THREE.Group();
            rHandJoint.name = 'RightHandJoint';
            rHandJoint.position.copy(rHandLocal);
            rElbowJoint.add(rHandJoint);

            const rHand = buildSculptedHand(THREE, rHandJoint, 1, g, m, 0.96);
            rHand.name = 'RightHandMesh';
            rHand.rotation.set(0.18, -0.06, -0.08);

            this.leftArmPivot = new THREE.Group();
            this.leftArmPivot.name = 'LeftArmPivot';
            this.leftArmPivot.position.copy(lShoulderPos);
            this.bodyPivot.add(this.leftArmPivot);

            const lPauldron = new THREE.Mesh(g.lShoulderPauldronGeo, m.vestShell);
            lPauldron.position.set(-0.008, 0.012, 0);
            lPauldron.castShadow = true;
            this.leftArmPivot.add(lPauldron);

            const lSleevePatch = new THREE.Mesh(
                new THREE.BoxGeometry(0.010, 0.056, 0.064),
                m.armorTan
            );
            lSleevePatch.position.set(-0.062, -0.105, 0);
            this.leftArmPivot.add(lSleevePatch);

            const lElbowLocal = lElbowPos.clone().sub(lShoulderPos);
            const lUpperDir = lElbowLocal.clone().normalize();
            const lUpperQuat = new THREE.Quaternion().setFromUnitVectors(
                new THREE.Vector3(0, -1, 0),
                lUpperDir
            );

            const lUpperJoint = new THREE.Group();
            lUpperJoint.name = 'LeftUpperJoint';
            lUpperJoint.quaternion.copy(lUpperQuat);
            this.leftArmPivot.add(lUpperJoint);

            const lUpperMesh = new THREE.Mesh(g.lUpperArmGeo, m.sleeve);
            lUpperMesh.scale.set(1, rUpperLocalScale(lElbowLocal.length(), lUpperLen), 1);
            lUpperMesh.castShadow = true;
            lUpperJoint.add(lUpperMesh);

            const lElbowJoint = new THREE.Group();
            lElbowJoint.name = 'LeftElbowJoint';
            lElbowJoint.position.copy(lElbowLocal);
            this.leftArmPivot.add(lElbowJoint);

            const lElbowTrans = new THREE.Mesh(g.elbowTransitionGeo, m.sleeve);
            lElbowTrans.quaternion.copy(lUpperQuat);
            lElbowJoint.add(lElbowTrans);

            const lElbowCap = new THREE.Mesh(g.elbowCapGeo, m.armorTan);
            lElbowCap.quaternion.copy(lUpperQuat);
            lElbowJoint.add(lElbowCap);

            const lHandLocal = lHandguardTarget.clone().sub(lElbowPos);
            const lForeDir = lHandLocal.clone().normalize();
            const lForeQuat = new THREE.Quaternion().setFromUnitVectors(
                new THREE.Vector3(0, -1, 0),
                lForeDir
            );

            const lForearmJoint = new THREE.Group();
            lForearmJoint.name = 'LeftForearmJoint';
            lForearmJoint.quaternion.copy(lForeQuat);
            lElbowJoint.add(lForearmJoint);

            const lForearmMesh = new THREE.Mesh(g.lForearmGeo, m.sleeve);
            lForearmMesh.scale.set(1, rUpperLocalScale(lHandLocal.length(), lForeLen), 1);
            lForearmMesh.castShadow = true;
            lForearmJoint.add(lForearmMesh);

            const lHandJoint = new THREE.Group();
            lHandJoint.name = 'LeftHandJoint';
            lHandJoint.position.copy(lHandLocal);
            lElbowJoint.add(lHandJoint);

            const lHand = buildSculptedHand(THREE, lHandJoint, -1, g, m, 0.92);
            lHand.name = 'LeftHandMesh';
            lHand.rotation.set(0.22, 0.10, 0.08);

            // --- 4. 腿分兩部分：大腿段（thighGroup）＋ 小腿段（shinGroup 接於膝蓋處） ---
            // 預設腿部與膝蓋朝向斜外：左腳逆時針 +5°、右腳順時針 -5°
            // 左腿：髖關節 -> 大腿段 -> 膝關節 -> 小腿段 + 作戰靴
            this.leftLegPivot = new THREE.Group();
            this.leftLegPivot.name = 'LeftLegPivot';
            this.leftLegPivot.position.set(-0.116, 0.81, 0);
            this.leftLegPivot.rotation.y = LEFT_LEG_YAW_RAD;

            this.leftThighGroup = new THREE.Group();
            this.leftThighGroup.name = 'LeftThighGroup';
            this.leftThighGroup.rotation.y = LEFT_LEG_YAW_RAD;
            this.leftLegPivot.add(this.leftThighGroup);

            const lThighMesh = new THREE.Mesh(g.lThighGeo, m.uniform);
            lThighMesh.name = 'LeftThighMesh';
            lThighMesh.castShadow = true;
            this.leftThighGroup.add(lThighMesh);

            this.leftKneePivot = new THREE.Group();
            this.leftKneePivot.name = 'LeftKneePivot';
            this.leftKneePivot.position.set(0, -0.37, 0);
            this.leftThighGroup.add(this.leftKneePivot);

            const lKneeTrans = new THREE.Mesh(g.kneeTransitionGeo, m.uniform);
            lKneeTrans.position.set(0, 0.005, -0.004);
            this.leftKneePivot.add(lKneeTrans);

            const lKneeCap = new THREE.Mesh(g.kneeCapGeo, m.armorTan);
            lKneeCap.position.set(0, 0.005, -0.008);
            this.leftKneePivot.add(lKneeCap);

            const lKneeStrap = new THREE.Mesh(
                new THREE.CylinderGeometry(0.068, 0.064, 0.016, 16),
                m.pouchDark
            );
            lKneeStrap.position.set(0, 0.005, -0.004);
            this.leftKneePivot.add(lKneeStrap);

            this.leftShinGroup = new THREE.Group();
            this.leftShinGroup.name = 'LeftShinGroup';
            this.leftKneePivot.add(this.leftShinGroup);

            const lShinMesh = new THREE.Mesh(g.lShinGeo, m.uniform);
            lShinMesh.name = 'LeftShinMesh';
            lShinMesh.castShadow = true;
            this.leftShinGroup.add(lShinMesh);

            buildCompleteCombatBoot(THREE, this.leftShinGroup, g, m);
            this.bodyPivot.add(this.leftLegPivot);

            // 右腿：髖關節 -> 大腿段（含快拔槍套） -> 膝關節 -> 小腿段 + 作戰靴
            this.rightLegPivot = new THREE.Group();
            this.rightLegPivot.name = 'RightLegPivot';
            this.rightLegPivot.position.set(0.116, 0.81, 0);
            this.rightLegPivot.rotation.y = RIGHT_LEG_YAW_RAD;

            this.rightThighGroup = new THREE.Group();
            this.rightThighGroup.name = 'RightThighGroup';
            this.rightThighGroup.rotation.y = RIGHT_LEG_YAW_RAD;
            this.rightLegPivot.add(this.rightThighGroup);

            const rThighMesh = new THREE.Mesh(g.rThighGeo, m.uniform);
            rThighMesh.name = 'RightThighMesh';
            rThighMesh.castShadow = true;
            this.rightThighGroup.add(rThighMesh);

            const dropStrap = new THREE.Mesh(
                new THREE.BoxGeometry(0.026, 0.135, 0.014),
                m.armorTan
            );
            dropStrap.position.set(0.088, -0.055, -0.01);
            this.rightThighGroup.add(dropStrap);

            const thighStrapTop = new THREE.Mesh(
                new THREE.CylinderGeometry(0.086, 0.086, 0.016, 18),
                m.pouchDark
            );
            thighStrapTop.position.set(0, -0.145, 0);
            this.rightThighGroup.add(thighStrapTop);

            const thighStrapBot = new THREE.Mesh(
                new THREE.CylinderGeometry(0.082, 0.082, 0.016, 18),
                m.pouchDark
            );
            thighStrapBot.position.set(0, -0.225, 0);
            this.rightThighGroup.add(thighStrapBot);

            const holsterMount = new THREE.Mesh(
                new THREE.BoxGeometry(0.036, 0.145, 0.095),
                m.armorTan
            );
            holsterMount.position.set(0.088, -0.175, -0.01);
            holsterMount.castShadow = true;
            this.rightThighGroup.add(holsterMount);

            const holsterShell = new THREE.Mesh(
                new THREE.BoxGeometry(0.042, 0.125, 0.072),
                m.pouchDark
            );
            holsterShell.position.set(0.102, -0.185, -0.01);
            holsterShell.castShadow = true;
            this.rightThighGroup.add(holsterShell);

            const sidearmGrip = new THREE.Mesh(
                new THREE.BoxGeometry(0.026, 0.065, 0.032),
                m.m4Receiver
            );
            sidearmGrip.position.set(0.102, -0.115, 0.012);
            sidearmGrip.rotation.x = 0.25;
            this.rightThighGroup.add(sidearmGrip);

            this.rightKneePivot = new THREE.Group();
            this.rightKneePivot.name = 'RightKneePivot';
            this.rightKneePivot.position.set(0, -0.37, 0);
            this.rightThighGroup.add(this.rightKneePivot);

            const rKneeTrans = new THREE.Mesh(g.kneeTransitionGeo, m.uniform);
            rKneeTrans.position.set(0, 0.005, -0.004);
            this.rightKneePivot.add(rKneeTrans);

            const rKneeCap = new THREE.Mesh(g.kneeCapGeo, m.armorTan);
            rKneeCap.position.set(0, 0.005, -0.008);
            this.rightKneePivot.add(rKneeCap);

            const rKneeStrap = new THREE.Mesh(
                new THREE.CylinderGeometry(0.068, 0.064, 0.016, 16),
                m.pouchDark
            );
            rKneeStrap.position.set(0, 0.005, -0.004);
            this.rightKneePivot.add(rKneeStrap);

            this.rightShinGroup = new THREE.Group();
            this.rightShinGroup.name = 'RightShinGroup';
            this.rightKneePivot.add(this.rightShinGroup);

            const rShinMesh = new THREE.Mesh(g.rShinGeo, m.uniform);
            rShinMesh.name = 'RightShinMesh';
            rShinMesh.castShadow = true;
            this.rightShinGroup.add(rShinMesh);

            buildCompleteCombatBoot(THREE, this.rightShinGroup, g, m);
            this.bodyPivot.add(this.rightLegPivot);

            this._flashTargets = [
                { mesh: this.torsoMesh, origMat: m.uniform },
                { mesh: wrapVest, origMat: m.vestShell },
                { mesh: this.headMesh, origMat: m.balaclava },
                { mesh: helmetMesh, origMat: m.helmet },
                { mesh: lThighMesh, origMat: m.uniform },
                { mesh: rThighMesh, origMat: m.uniform },
                { mesh: lShinMesh, origMat: m.uniform },
                { mesh: rShinMesh, origMat: m.uniform }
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
            this.moveSpeed = typeof moveSpeed === 'number' && !Number.isNaN(moveSpeed) ? moveSpeed : 0;

            if (this._hitFlashTimer > 0) {
                this._hitFlashTimer = Math.max(0, this._hitFlashTimer - dt);
                if (this._hitFlashTimer <= 0) {
                    this._restoreFlashMaterials();
                }
            }

            if (!this.alive) {
                this._deathTimer += dt;
                const fallAngle = Math.min(Math.PI * 0.5, this._deathTimer * 6.5);
                if (this.bodyPivot) {
                    this.bodyPivot.rotation.x = fallAngle;
                }
                if (this._deathTimer > 1.4 && this.rootGroup) {
                    this.rootGroup.visible = false;
                }
                return;
            }

            if (!this.rootGroup) return;
            this.rootGroup.visible = true;
            this.rootGroup.position.set(this.position.x, this.position.y, this.position.z);
            this.rootGroup.rotation.y = this.yaw;

            if (this.leftLegPivot) {
                this.leftLegPivot.rotation.y = LEFT_LEG_YAW_RAD;
            }
            if (this.leftThighGroup) {
                this.leftThighGroup.rotation.y = LEFT_LEG_YAW_RAD;
            }
            if (this.rightLegPivot) {
                this.rightLegPivot.rotation.y = RIGHT_LEG_YAW_RAD;
            }
            if (this.rightThighGroup) {
                this.rightThighGroup.rotation.y = RIGHT_LEG_YAW_RAD;
            }

            const peekTarget = this.isPeeking ? 1.0 : 0.0;
            this._peekBlend = lerpNum(this._peekBlend, peekTarget, 1 - Math.exp(-14 * dt));
            const pDir = this.peekSide >= 0 ? 1 : -1;
            if (this.headGroup) {
                this.headGroup.position.x = pDir * 0.04 * this._peekBlend;
            }

            const nvgTarget = this.nvgDeployed ? 1.0 : 0.0;
            this._nvgBlend = lerpNum(this._nvgBlend, nvgTarget, 1 - Math.exp(-12 * dt));
            if (this.nvgPivot) {
                this.nvgPivot.rotation.x = lerpNum(-0.78, 0.06, this._nvgBlend);
            }
        }

        getHitVolumes() {
            const crouchOffset = this.isCrouching ? -0.32 : -0.14;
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
                    minY: this.position.y + 0.12,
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

        _syncEntityFromExternalSources(ent, dt) {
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
                    const prevX = ent.position.x;
                    const prevZ = ent.position.z;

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
                    if (typeof rec.isSliding === 'boolean') {
                        ent.isSliding = rec.isSliding;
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

                    const vel = rec.velocity || rec.vel || null;
                    if (vel && typeof vel.x === 'number' && typeof vel.z === 'number') {
                        ent.velocity.x = vel.x;
                        ent.velocity.y = typeof vel.y === 'number' ? vel.y : 0;
                        ent.velocity.z = vel.z;
                        return typeof rec.speed === 'number' ? rec.speed : Math.hypot(vel.x, vel.z);
                    }

                    const vx = (ent.position.x - prevX) / dt;
                    const vz = (ent.position.z - prevZ) / dt;
                    ent.velocity.x = vx;
                    ent.velocity.y = 0;
                    ent.velocity.z = vz;
                    return typeof rec.speed === 'number' ? rec.speed : Math.hypot(vx, vz);
                }
            }

            if (GameState && typeof GameState.get === 'function') {
                const list = GameState.get('enemies.list', null);
                if (Array.isArray(list)) {
                    const item = list.find((e) => e && e.id === ent.id);
                    if (item && item.position) {
                        const prevX = ent.position.x;
                        const prevZ = ent.position.z;
                        ent.position.x = typeof item.position.x === 'number' ? item.position.x : ent.position.x;
                        ent.position.y = typeof item.position.y === 'number' ? item.position.y : ent.position.y;
                        ent.position.z = typeof item.position.z === 'number' ? item.position.z : ent.position.z;
                        if (typeof item.yaw === 'number') ent.yaw = item.yaw;
                        const vx = (ent.position.x - prevX) / dt;
                        const vz = (ent.position.z - prevZ) / dt;
                        ent.velocity.x = vx;
                        ent.velocity.z = vz;
                        return typeof item.speed === 'number' ? item.speed : Math.hypot(vx, vz);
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

                const reportedSpeed = this._syncEntityFromExternalSources(ent, dt);
                const dx = ent.position.x - prevX;
                const dz = ent.position.z - prevZ;
                const derivedSpeed = Math.hypot(dx, dz) / dt;

                if (typeof reportedSpeed !== 'number') {
                    ent.velocity.x = dx / dt;
                    ent.velocity.z = dz / dt;
                }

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
