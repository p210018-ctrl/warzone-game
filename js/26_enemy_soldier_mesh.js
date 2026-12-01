/**
 * ============================================================================
 * 26_enemy_soldier_mesh.js
 * 敵軍特勤士兵完整戰術裝備、夜視儀、護目鏡、戰術腰掛／快拔與同款 M4A1 URGI
 * （參考特勤裝備構型與 14_weapon_m4_urgi.js 槍型比例，採用獨立敵軍色系）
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
            // 獨立敵軍戰術色系：橄欖棕 / 沙土卡其 / 深胡桃 / 古銅金屬（區別於第一人稱手模灰白迷彩與黑手套）
            armor: 0x565c3e,         // 橄欖沙棕戰術防彈背心
            armorTrim: 0x7a6846,     // 沙土扣具、護膝與快拔底板
            uniform: 0x2c2924,       // 深胡桃作戰服
            balaclava: 0x1e1b18,     // 深色戰術頭套
            helmet: 0x454a36,        // 戰術作戰頭盔
            nvgBody: 0x3b3830,       // 雙筒夜視儀鏡身
            nvgLens: 0x2d6a5a,       // 夜視儀物鏡鍍膜
            goggleFrame: 0x2a2621,   // 戰術護目鏡框
            goggleLens: 0xc48b28,    // 琥珀金戰術護目鏡片
            pouch: 0x3a3428,         // 戰術腰掛彈匣袋與作戰靴
            gloveArmor: 0x69593e,    // 手套指節護甲
            m4Receiver: 0x232529,    // M4 上下機匣與槍托
            m4SandRail: 0xb58f57,    // M4 URGI 沙色六角護木
            m4Mag: 0x1b1d21,         // M4 彈匣
            m4Metal: 0x6e624b,       // M4 槍管與導軌金屬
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

    function buildEnemyUniformTextures(ThreeMod, texBucket, seedVal) {
        if (!ThreeMod || typeof document === 'undefined') {
            return { map: null, normalMap: null, roughnessMap: null };
        }
        const size = 256;
        const bcCanvas = document.createElement('canvas');
        bcCanvas.width = size;
        bcCanvas.height = size;
        const bcCtx = bcCanvas.getContext('2d');

        const nCanvas = document.createElement('canvas');
        nCanvas.width = size;
        nCanvas.height = size;
        const nCtx = nCanvas.getContext('2d');

        const rCanvas = document.createElement('canvas');
        rCanvas.width = size;
        rCanvas.height = size;
        const rCtx = rCanvas.getContext('2d');

        if (!bcCtx || !nCtx || !rCtx) {
            return { map: null, normalMap: null, roughnessMap: null };
        }

        let seed = (seedVal || 5107) >>> 0;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        const palette = [
            [46, 43, 38],
            [68, 63, 52],
            [86, 82, 62],
            [56, 52, 44]
        ];

        const cell = 4;
        const bcImg = bcCtx.createImageData(size, size);
        const rImg = rCtx.createImageData(size, size);
        const heightGrid = new Float32Array(size * size);

        for (let y = 0; y < size; y += cell) {
            for (let x = 0; x < size; x += cell) {
                const cIdx = Math.floor(rand() * palette.length);
                const base = palette[cIdx];
                const patchJitter = (rand() - 0.5) * 18;
                for (let dy = 0; dy < cell && y + dy < size; dy++) {
                    for (let dx = 0; dx < cell && x + dx < size; dx++) {
                        const px = x + dx;
                        const py = y + dy;
                        const idx = py * size + px;
                        const fold =
                            Math.sin(px * 0.08 + py * 0.12) * 14 +
                            Math.cos(px * 0.18 - py * 0.10) * 9 +
                            Math.sin(py * 0.36) * 4;
                        const grain = (rand() - 0.5) * 9;

                        const r = clampNum(base[0] + patchJitter * 0.65 + fold + grain, 18, 200);
                        const g = clampNum(base[1] + patchJitter * 0.65 + fold + grain, 18, 195);
                        const b = clampNum(base[2] + patchJitter * 0.65 + fold + grain, 16, 180);

                        const o = idx * 4;
                        bcImg.data[o] = r;
                        bcImg.data[o + 1] = g;
                        bcImg.data[o + 2] = b;
                        bcImg.data[o + 3] = 255;

                        const hVal = (r + g + b) / (3 * 255);
                        heightGrid[idx] = hVal;

                        const roughVal = clampNum((0.76 - (hVal - 0.35) * 0.25) * 255, 55, 245);
                        rImg.data[o] = roughVal;
                        rImg.data[o + 1] = roughVal;
                        rImg.data[o + 2] = roughVal;
                        rImg.data[o + 3] = 255;
                    }
                }
            }
        }

        const nImg = nCtx.createImageData(size, size);
        const nStrength = 3.5;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = y * size + x;
                const hL = heightGrid[y * size + Math.max(0, x - 1)];
                const hR = heightGrid[y * size + Math.min(size - 1, x + 1)];
                const hU = heightGrid[Math.max(0, y - 1) * size + x];
                const hD = heightGrid[Math.min(size - 1, y + 1) * size + x];

                let nx = -(hR - hL) * nStrength;
                let ny = -(hD - hU) * nStrength;
                let nz = 1.0;
                const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0;
                nx /= len;
                ny /= len;
                nz /= len;

                const o = idx * 4;
                nImg.data[o] = clampNum((nx * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 1] = clampNum((ny * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 2] = clampNum((nz * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 3] = 255;
            }
        }

        bcCtx.putImageData(bcImg, 0, 0);
        nCtx.putImageData(nImg, 0, 0);
        rCtx.putImageData(rImg, 0, 0);

        const mapTex = new ThreeMod.CanvasTexture(bcCanvas);
        const normTex = new ThreeMod.CanvasTexture(nCanvas);
        const roughTex = new ThreeMod.CanvasTexture(rCanvas);

        if (ThreeMod.SRGBColorSpace) {
            mapTex.colorSpace = ThreeMod.SRGBColorSpace;
        }
        mapTex.wrapS = mapTex.wrapT = ThreeMod.RepeatWrapping;
        normTex.wrapS = normTex.wrapT = ThreeMod.RepeatWrapping;
        roughTex.wrapS = roughTex.wrapT = ThreeMod.RepeatWrapping;
        mapTex.repeat.set(2, 2);
        normTex.repeat.set(2, 2);
        roughTex.repeat.set(2, 2);

        texBucket.push(mapTex, normTex, roughTex);
        return { map: mapTex, normalMap: normTex, roughnessMap: roughTex };
    }

    function buildEnemyGearTextures(ThreeMod, texBucket, seedVal) {
        if (!ThreeMod || typeof document === 'undefined') {
            return { map: null, normalMap: null, roughnessMap: null };
        }
        const size = 256;
        const bcCanvas = document.createElement('canvas');
        bcCanvas.width = size;
        bcCanvas.height = size;
        const bcCtx = bcCanvas.getContext('2d');

        const nCanvas = document.createElement('canvas');
        nCanvas.width = size;
        nCanvas.height = size;
        const nCtx = nCanvas.getContext('2d');

        const rCanvas = document.createElement('canvas');
        rCanvas.width = size;
        rCanvas.height = size;
        const rCtx = rCanvas.getContext('2d');

        if (!bcCtx || !nCtx || !rCtx) {
            return { map: null, normalMap: null, roughnessMap: null };
        }

        let seed = (seedVal || 8821) >>> 0;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        const bcImg = bcCtx.createImageData(size, size);
        const rImg = rCtx.createImageData(size, size);
        const hGrid = new Float32Array(size * size);

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                let r = 86 + (rand() - 0.5) * 8;
                let g = 92 + (rand() - 0.5) * 7;
                let b = 64 + (rand() - 0.5) * 6;

                const molleRow = (y % 22) < 5;
                const gripDot = (((x + y * 2) % 4) === 0) && ((y % 2) === 0);
                if (molleRow) {
                    r += 16;
                    g += 15;
                    b += 10;
                }
                if (gripDot) {
                    r += 12;
                    g += 11;
                    b += 8;
                }

                const idx = y * size + x;
                const o = idx * 4;
                bcImg.data[o] = clampNum(r, 20, 210);
                bcImg.data[o + 1] = clampNum(g, 18, 205);
                bcImg.data[o + 2] = clampNum(b, 15, 180);
                bcImg.data[o + 3] = 255;

                const hVal = (r + g + b) / (3 * 255);
                hGrid[idx] = hVal;

                const roughVal = clampNum((0.58 - (hVal - 0.30) * 0.24) * 255, 50, 240);
                rImg.data[o] = roughVal;
                rImg.data[o + 1] = roughVal;
                rImg.data[o + 2] = roughVal;
                rImg.data[o + 3] = 255;
            }
        }

        const nImg = nCtx.createImageData(size, size);
        const nStrength = 3.7;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = y * size + x;
                const hL = hGrid[y * size + Math.max(0, x - 1)];
                const hR = hGrid[y * size + Math.min(size - 1, x + 1)];
                const hU = hGrid[Math.max(0, y - 1) * size + x];
                const hD = hGrid[Math.min(size - 1, y + 1) * size + x];

                let nx = -(hR - hL) * nStrength;
                let ny = -(hD - hU) * nStrength;
                let nz = 1.0;
                const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0;
                nx /= len;
                ny /= len;
                nz /= len;

                const o = idx * 4;
                nImg.data[o] = clampNum((nx * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 1] = clampNum((ny * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 2] = clampNum((nz * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 3] = 255;
            }
        }

        bcCtx.putImageData(bcImg, 0, 0);
        nCtx.putImageData(nImg, 0, 0);
        rCtx.putImageData(rImg, 0, 0);

        const mapTex = new ThreeMod.CanvasTexture(bcCanvas);
        const normTex = new ThreeMod.CanvasTexture(nCanvas);
        const roughTex = new ThreeMod.CanvasTexture(rCanvas);

        if (ThreeMod.SRGBColorSpace) {
            mapTex.colorSpace = ThreeMod.SRGBColorSpace;
        }
        mapTex.wrapS = mapTex.wrapT = ThreeMod.RepeatWrapping;
        normTex.wrapS = normTex.wrapT = ThreeMod.RepeatWrapping;
        roughTex.wrapS = roughTex.wrapT = ThreeMod.RepeatWrapping;

        texBucket.push(mapTex, normTex, roughTex);
        return { map: mapTex, normalMap: normTex, roughnessMap: roughTex };
    }

    function createEnemyMaterialsBundle(ThreeMod, matBucket, texBucket) {
        const uniformTex = buildEnemyUniformTextures(ThreeMod, texBucket, 5107);
        const gearTex = buildEnemyGearTextures(ThreeMod, texBucket, 8821);
        const p = SOLDIER_SPECS.palette;

        const armorMat = new ThreeMod.MeshStandardMaterial({
            map: gearTex.map,
            normalMap: gearTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.35, 1.35),
            roughnessMap: gearTex.roughnessMap,
            color: p.armor,
            roughness: 0.62,
            metalness: 0.25,
            side: ThreeMod.DoubleSide
        });

        const armorTrimMat = new ThreeMod.MeshStandardMaterial({
            map: gearTex.map,
            color: p.armorTrim,
            roughness: 0.52,
            metalness: 0.36,
            side: ThreeMod.DoubleSide
        });

        const uniformMat = new ThreeMod.MeshStandardMaterial({
            map: uniformTex.map,
            normalMap: uniformTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.35, 1.35),
            roughnessMap: uniformTex.roughnessMap,
            color: p.uniform,
            roughness: 0.82,
            metalness: 0.08,
            side: ThreeMod.DoubleSide
        });

        const balaclavaMat = new ThreeMod.MeshStandardMaterial({
            map: uniformTex.map,
            color: p.balaclava,
            roughness: 0.88,
            metalness: 0.05,
            side: ThreeMod.DoubleSide
        });

        const helmetMat = new ThreeMod.MeshStandardMaterial({
            map: gearTex.map,
            normalMap: gearTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.25, 1.25),
            color: p.helmet,
            roughness: 0.48,
            metalness: 0.42,
            side: ThreeMod.DoubleSide
        });

        const nvgBodyMat = new ThreeMod.MeshStandardMaterial({
            color: p.nvgBody,
            roughness: 0.38,
            metalness: 0.72
        });

        const nvgLensMat = new ThreeMod.MeshPhysicalMaterial({
            color: p.nvgLens,
            emissive: 0x0c241e,
            emissiveIntensity: 0.35,
            roughness: 0.12,
            metalness: 0.85,
            clearcoat: 0.9
        });

        const goggleFrameMat = new ThreeMod.MeshStandardMaterial({
            color: p.goggleFrame,
            roughness: 0.55,
            metalness: 0.25
        });

        const goggleLensMat = new ThreeMod.MeshPhysicalMaterial({
            color: p.goggleLens,
            roughness: 0.14,
            metalness: 0.72,
            clearcoat: 0.88,
            clearcoatRoughness: 0.1
        });

        const pouchMat = new ThreeMod.MeshStandardMaterial({
            map: gearTex.map,
            color: p.pouch,
            roughness: 0.72,
            metalness: 0.16,
            side: ThreeMod.DoubleSide
        });

        const gloveArmorMat = new ThreeMod.MeshStandardMaterial({
            map: gearTex.map,
            normalMap: gearTex.normalMap,
            normalScale: new ThreeMod.Vector2(1.3, 1.3),
            color: p.gloveArmor,
            roughness: 0.58,
            metalness: 0.24,
            side: ThreeMod.DoubleSide
        });

        const m4ReceiverMat = new ThreeMod.MeshStandardMaterial({
            color: p.m4Receiver,
            roughness: 0.34,
            metalness: 0.86
        });

        const m4SandRailMat = new ThreeMod.MeshStandardMaterial({
            map: gearTex.map,
            color: p.m4SandRail,
            roughness: 0.42,
            metalness: 0.62
        });

        const m4MagMat = new ThreeMod.MeshStandardMaterial({
            color: p.m4Mag,
            roughness: 0.45,
            metalness: 0.55
        });

        const m4MetalMat = new ThreeMod.MeshStandardMaterial({
            color: p.m4Metal,
            roughness: 0.28,
            metalness: 0.9
        });

        const hitFlashMat = new ThreeMod.MeshBasicMaterial({ color: p.hitFlash });

        matBucket.push(
            armorMat,
            armorTrimMat,
            uniformMat,
            balaclavaMat,
            helmetMat,
            nvgBodyMat,
            nvgLensMat,
            goggleFrameMat,
            goggleLensMat,
            pouchMat,
            gloveArmorMat,
            m4ReceiverMat,
            m4SandRailMat,
            m4MagMat,
            m4MetalMat,
            hitFlashMat
        );

        return {
            armor: armorMat,
            armorTrim: armorTrimMat,
            uniform: uniformMat,
            balaclava: balaclavaMat,
            helmet: helmetMat,
            nvgBody: nvgBodyMat,
            nvgLens: nvgLensMat,
            goggleFrame: goggleFrameMat,
            goggleLens: goggleLensMat,
            pouch: pouchMat,
            gloveArmor: gloveArmorMat,
            m4Receiver: m4ReceiverMat,
            m4SandRail: m4SandRailMat,
            m4Mag: m4MagMat,
            m4Metal: m4MetalMat,
            hitFlash: hitFlashMat
        };
    }

    function createSculptedSegmentGeo(ThreeMod, geoBucket, length, rStartW, rStartT, rEndW, rEndT) {
        const nu = 16;
        const nv = 18;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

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
                const crease =
                    0.0024 * Math.sin(t * 17.0 + cosT * 2.4) +
                    0.0012 * Math.cos(t * 29.0 - sinT * 3.0);

                const vIdx = i * nv + j;
                positions[vIdx * 3] = (rw + crease * 0.6) * cosT;
                positions[vIdx * 3 + 1] = -span;
                positions[vIdx * 3 + 2] = (rt + crease * 0.6) * sinT;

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

    function createSculptedTorsoGeo(ThreeMod, geoBucket) {
        const nu = 22;
        const nv = 24;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const yPos = (t - 0.5) * 0.62;

            const waistPinch = 1.0 - 0.10 * Math.exp(-Math.pow((t - 0.34) / 0.16, 2));
            const chestExpand = 1.0 + 0.18 * Math.exp(-Math.pow((t - 0.72) / 0.18, 2));
            const shoulderTaper = t > 0.85 ? lerpNum(1.0, 0.58, (t - 0.85) / 0.15) : 1.0;

            const rxBase = 0.198 * waistPinch * chestExpand * shoulderTaper;
            const rzBase = 0.144 * waistPinch * (1.0 + 0.14 * Math.sin(t * Math.PI)) * shoulderTaper;

            for (let j = 0; j < nv; j++) {
                const th = (j / nv) * Math.PI * 2.0;
                const cosT = Math.cos(th);
                const sinT = Math.sin(th);

                const pecSculpt = (sinT < -0.2 && t > 0.52 && t < 0.86)
                    ? 0.012 * Math.cos(cosT * 1.6) * Math.sin(((t - 0.52) / 0.34) * Math.PI)
                    : 0;
                const fabricRipple = 0.002 * Math.sin(yPos * 36.0 + cosT * 4.0);

                const vIdx = i * nv + j;
                positions[vIdx * 3] = (rxBase + fabricRipple) * cosT;
                positions[vIdx * 3 + 1] = yPos;
                positions[vIdx * 3 + 2] = (rzBase + pecSculpt + fabricRipple) * sinT;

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

    function createFingerPhalanxGeo(ThreeMod, geoBucket, len, rStart, rEnd) {
        const nu = 8;
        const nv = 12;
        const positions = new Float32Array(nu * nv * 3);
        const uvs = new Float32Array(nu * nv * 2);
        const indices = [];

        for (let i = 0; i < nu; i++) {
            const t = i / (nu - 1);
            const zPos = -t * len;
            const pad = 1.0 + 0.14 * Math.sin(t * Math.PI);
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
        const torsoGeo = createSculptedTorsoGeo(ThreeMod, geoBucket);
        const upperArmGeo = createSculptedSegmentGeo(ThreeMod, geoBucket, 0.27, 0.064, 0.058, 0.054, 0.048);
        const forearmGeo = createSculptedSegmentGeo(ThreeMod, geoBucket, 0.25, 0.054, 0.048, 0.042, 0.036);
        const thighGeo = createSculptedSegmentGeo(ThreeMod, geoBucket, 0.39, 0.088, 0.080, 0.072, 0.066);
        const shinGeo = createSculptedSegmentGeo(ThreeMod, geoBucket, 0.35, 0.068, 0.064, 0.048, 0.046);

        const jointSphereGeo = new ThreeMod.SphereGeometry(0.056, 14, 12);
        const kneeArmorGeo = new ThreeMod.SphereGeometry(0.074, 14, 12);
        kneeArmorGeo.scale(0.96, 0.88, 0.76);

        const phalanxGeo = createFingerPhalanxGeo(ThreeMod, geoBucket, 0.017, 0.0082, 0.0072);
        const knuckleSphereGeo = new ThreeMod.SphereGeometry(0.0085, 10, 8);

        geoBucket.push(
            torsoGeo,
            upperArmGeo,
            forearmGeo,
            thighGeo,
            shinGeo,
            jointSphereGeo,
            kneeArmorGeo,
            phalanxGeo,
            knuckleSphereGeo
        );

        return {
            torsoGeo: torsoGeo,
            upperArmGeo: upperArmGeo,
            forearmGeo: forearmGeo,
            thighGeo: thighGeo,
            shinGeo: shinGeo,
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
            mats.pouch
        );
        wristBand.position.set(0, -0.005, 0);
        handGroup.add(wristBand);

        const palmMesh = new ThreeMod.Mesh(
            new ThreeMod.SphereGeometry(0.044, 14, 12),
            mats.pouch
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

            const seg1 = new ThreeMod.Mesh(geos.phalanxGeo, mats.pouch);
            fRoot.add(seg1);

            const j2 = new ThreeMod.Group();
            j2.position.set(0, 0, -0.017);
            j2.rotation.x = 0.55;
            fRoot.add(j2);

            const k2 = new ThreeMod.Mesh(geos.knuckleSphereGeo, mats.gloveArmor);
            j2.add(k2);

            const seg2 = new ThreeMod.Mesh(geos.phalanxGeo, mats.pouch);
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

        const thumbSeg2 = new ThreeMod.Mesh(geos.phalanxGeo, mats.pouch);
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

        // 沙色六角護木（呼應 14_weapon_m4_urgi.js 造型）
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
            m.m4Metal
        );
        barrel.position.set(0, 0.012, -0.52);
        rifleGroup.add(barrel);

        const flashHider = new THREE.Mesh(
            new THREE.CylinderGeometry(0.014, 0.014, 0.038, 12).rotateX(Math.PI / 2),
            m.m4Receiver
        );
        flashHider.position.set(0, 0.012, -0.60);
        rifleGroup.add(flashHider);

        // 瞄具與前後準星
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

        // 槍托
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

        // 彈匣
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
            this.isPeeking = false;       // FMA 偷窺／側探姿態
            this.peekSide = 1;           // 1 = 向右探頭偷窺, -1 = 向左探頭偷窺
            this.nvgDeployed = false;    // 夜視儀是否放平於眼前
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

            // --- 1. 軀幹、戰術防彈衣、胸掛彈匣袋、腹甲與戰術腰掛 ---
            this.torsoMesh = new THREE.Mesh(g.torsoGeo, m.uniform);
            this.torsoMesh.position.set(0, 1.13, 0);
            this.torsoMesh.castShadow = true;
            this.torsoMesh.receiveShadow = true;
            this.bodyPivot.add(this.torsoMesh);

            const neckMesh = new THREE.Mesh(
                new THREE.CylinderGeometry(0.074, 0.09, 0.12, 16),
                m.balaclava
            );
            neckMesh.position.set(0, 1.44, 0.005);
            this.bodyPivot.add(neckMesh);

            const collarMesh = new THREE.Mesh(
                new THREE.TorusGeometry(0.098, 0.018, 10, 20).rotateX(Math.PI / 2),
                m.armorTrim
            );
            collarMesh.position.set(0, 1.425, 0.005);
            this.bodyPivot.add(collarMesh);

            // 前後防彈插板
            const frontPlateGeo = new THREE.CylinderGeometry(0.22, 0.20, 0.35, 18, 1, true, Math.PI * 0.62, Math.PI * 0.76);
            frontPlateGeo.scale(1.06, 1.0, 0.78);
            const frontPlate = new THREE.Mesh(frontPlateGeo, m.armor);
            frontPlate.position.set(0, 1.21, -0.01);
            frontPlate.castShadow = true;
            this.bodyPivot.add(frontPlate);

            const backPlateGeo = new THREE.CylinderGeometry(0.218, 0.198, 0.37, 18, 1, true, -Math.PI * 0.38, Math.PI * 0.76);
            backPlateGeo.scale(1.06, 1.0, 0.78);
            const backPlate = new THREE.Mesh(backPlateGeo, m.armor);
            backPlate.position.set(0, 1.21, 0.012);
            backPlate.castShadow = true;
            this.bodyPivot.add(backPlate);

            // 肩部快拆扣具與護墊
            for (const side of [-1, 1]) {
                const buckle = new THREE.Mesh(
                    new THREE.BoxGeometry(0.056, 0.024, 0.10),
                    m.armorTrim
                );
                buckle.position.set(side * 0.118, 1.388, -0.02);
                buckle.rotation.z = side * 0.22;
                this.bodyPivot.add(buckle);

                const deltoidPad = new THREE.Mesh(
                    new THREE.SphereGeometry(0.084, 14, 12),
                    m.armorTrim
                );
                deltoidPad.scale.set(1.08, 0.85, 0.96);
                deltoidPad.position.set(side * 0.248, 1.335, 0);
                deltoidPad.castShadow = true;
                this.bodyPivot.add(deltoidPad);

                // 背心側掛彈匣
                const vestSideMag = new THREE.Mesh(
                    new THREE.BoxGeometry(0.032, 0.115, 0.056),
                    m.pouch
                );
                vestSideMag.position.set(side * 0.215, 1.12, -0.045);
                vestSideMag.rotation.y = side * 0.35;
                this.bodyPivot.add(vestSideMag);
            }

            // 前胸四聯彈匣袋
            for (let i = 0; i < 4; i++) {
                const xOff = (-1.5 + i) * 0.054;
                const magPouch = new THREE.Mesh(
                    new THREE.BoxGeometry(0.042, 0.128, 0.034),
                    m.pouch
                );
                magPouch.position.set(xOff, 1.15, -0.162);
                magPouch.castShadow = true;
                this.bodyPivot.add(magPouch);

                const strap = new THREE.Mesh(
                    new THREE.BoxGeometry(0.044, 0.018, 0.037),
                    m.armorTrim
                );
                strap.position.set(xOff, 1.196, -0.162);
                this.bodyPivot.add(strap);
            }

            // 腹甲護板
            const groinPlate = new THREE.Mesh(
                new THREE.BoxGeometry(0.165, 0.125, 0.026),
                m.armorTrim
            );
            groinPlate.position.set(0, 0.89, -0.132);
            groinPlate.rotation.x = 0.28;
            groinPlate.castShadow = true;
            this.bodyPivot.add(groinPlate);

            // 戰術腰帶與腰掛彈匣／雜物袋
            const beltGeo = new THREE.CylinderGeometry(0.188, 0.182, 0.076, 22);
            beltGeo.scale(1.08, 1.0, 0.78);
            const beltMesh = new THREE.Mesh(beltGeo, m.pouch);
            beltMesh.position.set(0, 0.84, 0);
            beltMesh.castShadow = true;
            this.bodyPivot.add(beltMesh);

            for (let pIdx = -2; pIdx <= 2; pIdx++) {
                if (pIdx === 0) continue;
                const beltPouch = new THREE.Mesh(
                    new THREE.BoxGeometry(0.048, 0.105, 0.038),
                    pIdx > 0 ? m.armorTrim : m.pouch
                );
                beltPouch.position.set(pIdx * 0.072, 0.825, -0.142);
                beltPouch.castShadow = true;
                this.bodyPivot.add(beltPouch);
            }

            const utilityPouch = new THREE.Mesh(
                new THREE.BoxGeometry(0.068, 0.115, 0.105),
                m.armorTrim
            );
            utilityPouch.position.set(-0.222, 0.825, 0.01);
            utilityPouch.castShadow = true;
            this.bodyPivot.add(utilityPouch);

            // --- 2. 頭部、戰術頭套、作戰頭盔、戰術護目鏡與雙筒夜視儀 ---
            this.headGroup = new THREE.Group();
            this.headGroup.position.set(0, SOLDIER_SPECS.headCenterY, 0);
            this.bodyPivot.add(this.headGroup);

            const skullGeo = new THREE.SphereGeometry(0.126, 22, 18);
            skullGeo.scale(0.92, 1.14, 1.08);
            this.headMesh = new THREE.Mesh(skullGeo, m.balaclava);
            this.headMesh.position.set(0, 0, 0.004);
            this.headMesh.castShadow = true;
            this.headGroup.add(this.headMesh);

            const jawGeo = new THREE.SphereGeometry(0.098, 16, 14);
            jawGeo.scale(0.94, 0.82, 1.04);
            const jawMesh = new THREE.Mesh(jawGeo, m.balaclava);
            jawMesh.position.set(0, -0.074, -0.014);
            this.headGroup.add(jawMesh);

            const helmetGeo = new THREE.SphereGeometry(0.145, 24, 18, 0, Math.PI * 2, 0, Math.PI * 0.65);
            helmetGeo.scale(0.96, 1.05, 1.12);
            const helmetMesh = new THREE.Mesh(helmetGeo, m.helmet);
            helmetMesh.position.set(0, 0.022, 0.012);
            helmetMesh.castShadow = true;
            this.headGroup.add(helmetMesh);

            const helmetRim = new THREE.Mesh(
                new THREE.TorusGeometry(0.135, 0.011, 10, 22).rotateX(Math.PI / 2),
                m.armorTrim
            );
            helmetRim.scale.set(0.96, 1.12, 1.0);
            helmetRim.position.set(0, 0.014, 0.012);
            this.headGroup.add(helmetRim);

            // 戰術護目鏡
            const goggleFrame = new THREE.Mesh(
                new THREE.BoxGeometry(0.212, 0.052, 0.028),
                m.goggleFrame
            );
            goggleFrame.position.set(0, 0.012, -0.126);
            this.headGroup.add(goggleFrame);

            const goggleLens = new THREE.Mesh(
                new THREE.BoxGeometry(0.19, 0.036, 0.012),
                m.goggleLens
            );
            goggleLens.position.set(0, 0.012, -0.141);
            this.headGroup.add(goggleLens);

            // 額前夜視儀底座與可翻折雙筒夜視儀
            const nvgMount = new THREE.Mesh(
                new THREE.BoxGeometry(0.056, 0.046, 0.028),
                m.armorTrim
            );
            nvgMount.position.set(0, 0.072, -0.144);
            nvgMount.rotation.x = -0.18;
            this.headGroup.add(nvgMount);

            this.nvgPivot = new THREE.Group();
            this.nvgPivot.position.set(0, 0.088, -0.155);
            this.nvgPivot.rotation.x = -0.78; // 預設上掀待命，可切換下翻至眼前
            this.headGroup.add(this.nvgPivot);

            const nvgBridge = new THREE.Mesh(
                new THREE.BoxGeometry(0.086, 0.022, 0.032),
                m.nvgBody
            );
            this.nvgPivot.add(nvgBridge);

            for (const side of [-1, 1]) {
                const tube = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.021, 0.023, 0.072, 14).rotateX(Math.PI / 2),
                    m.nvgBody
                );
                tube.position.set(side * 0.032, -0.004, -0.042);
                this.nvgPivot.add(tube);

                const lens = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.017, 0.017, 0.01, 14).rotateX(Math.PI / 2),
                    m.nvgLens
                );
                lens.position.set(side * 0.032, -0.004, -0.078);
                this.nvgPivot.add(lens);

                const earCup = new THREE.Mesh(
                    new THREE.CylinderGeometry(0.044, 0.044, 0.026, 16).rotateZ(Math.PI / 2),
                    m.armor
                );
                earCup.position.set(side * 0.128, -0.012, 0.012);
                this.headGroup.add(earCup);

                const sideRail = new THREE.Mesh(
                    new THREE.BoxGeometry(0.014, 0.02, 0.115),
                    m.m4Metal
                );
                sideRail.position.set(side * 0.138, 0.035, 0.005);
                this.headGroup.add(sideRail);
            }

            // --- 3. 分段四肢、雕刻手套與同款 M4A1 URGI ---
            this.leftArmPivot = new THREE.Group();
            this.leftArmPivot.position.set(-0.252, 1.32, 0);

            const lUpperMesh = new THREE.Mesh(g.upperArmGeo, m.uniform);
            lUpperMesh.rotation.x = -0.62;
            lUpperMesh.castShadow = true;
            this.leftArmPivot.add(lUpperMesh);

            const lElbowJoint = new THREE.Mesh(g.jointSphereGeo, m.armorTrim);
            lElbowJoint.position.set(0.01, -0.22, -0.14);
            this.leftArmPivot.add(lElbowJoint);

            const lForearmMesh = new THREE.Mesh(g.forearmGeo, m.uniform);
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

            const rUpperMesh = new THREE.Mesh(g.upperArmGeo, m.uniform);
            rUpperMesh.rotation.x = -0.46;
            rUpperMesh.castShadow = true;
            this.rightArmPivot.add(rUpperMesh);

            const rElbowJoint = new THREE.Mesh(g.jointSphereGeo, m.armorTrim);
            rElbowJoint.position.set(0, -0.22, -0.07);
            this.rightArmPivot.add(rElbowJoint);

            const rForearmMesh = new THREE.Mesh(g.forearmGeo, m.uniform);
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

            // --- 4. 大腿、護膝、戰術快拔槍套、小腿與作戰靴 ---
            this.leftLegPivot = new THREE.Group();
            this.leftLegPivot.position.set(-0.118, 0.82, 0);

            const lThighMesh = new THREE.Mesh(g.thighGeo, m.uniform);
            lThighMesh.castShadow = true;
            this.leftLegPivot.add(lThighMesh);

            const lKneeJoint = new THREE.Mesh(g.kneeArmorGeo, m.armorTrim);
            lKneeJoint.position.set(0, -0.38, -0.052);
            this.leftLegPivot.add(lKneeJoint);

            const lShinMesh = new THREE.Mesh(g.shinGeo, m.uniform);
            lShinMesh.position.set(0, -0.39, 0);
            lShinMesh.castShadow = true;
            this.leftLegPivot.add(lShinMesh);

            const lBoot = new THREE.Mesh(
                new THREE.BoxGeometry(0.098, 0.074, 0.215),
                m.pouch
            );
            lBoot.position.set(0, -0.765, -0.042);
            lBoot.castShadow = true;
            this.leftLegPivot.add(lBoot);

            this.bodyPivot.add(this.leftLegPivot);

            this.rightLegPivot = new THREE.Group();
            this.rightLegPivot.position.set(0.118, 0.82, 0);

            const rThighMesh = new THREE.Mesh(g.thighGeo, m.uniform);
            rThighMesh.castShadow = true;
            this.rightLegPivot.add(rThighMesh);

            // 右大腿戰術快拔槍套與副武器握把
            const holsterMount = new THREE.Mesh(
                new THREE.BoxGeometry(0.036, 0.145, 0.095),
                m.armorTrim
            );
            holsterMount.position.set(0.088, -0.175, -0.01);
            holsterMount.castShadow = true;
            this.rightLegPivot.add(holsterMount);

            const holsterShell = new THREE.Mesh(
                new THREE.BoxGeometry(0.042, 0.125, 0.072),
                m.pouch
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

            const rKneeJoint = new THREE.Mesh(g.kneeArmorGeo, m.armorTrim);
            rKneeJoint.position.set(0, -0.38, -0.052);
            this.rightLegPivot.add(rKneeJoint);

            const rShinMesh = new THREE.Mesh(g.shinGeo, m.uniform);
            rShinMesh.position.set(0, -0.39, 0);
            rShinMesh.castShadow = true;
            this.rightLegPivot.add(rShinMesh);

            const rBoot = new THREE.Mesh(
                new THREE.BoxGeometry(0.098, 0.074, 0.215),
                m.pouch
            );
            rBoot.position.set(0, -0.765, -0.042);
            rBoot.castShadow = true;
            this.rightLegPivot.add(rBoot);

            this.bodyPivot.add(this.rightLegPivot);

            this._flashTargets = [
                { mesh: this.torsoMesh, origMat: m.uniform },
                { mesh: frontPlate, origMat: m.armor },
                { mesh: backPlate, origMat: m.armor },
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

            // FMA 偷窺側探姿態平滑過渡
            const peekTarget = this.isPeeking ? 1.0 : 0.0;
            this._peekBlend = lerpNum(this._peekBlend, peekTarget, 1 - Math.exp(-14 * dt));
            const pDir = this.peekSide >= 0 ? 1 : -1;
            this.bodyPivot.position.x = pDir * 0.13 * this._peekBlend;
            this.bodyPivot.rotation.z = -pDir * 0.22 * this._peekBlend;
            if (this.headGroup) {
                this.headGroup.position.x = pDir * 0.05 * this._peekBlend;
                this.headGroup.rotation.z = -pDir * 0.14 * this._peekBlend;
            }

            // 夜視儀翻轉角度平滑過渡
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
