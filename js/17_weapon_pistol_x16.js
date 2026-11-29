(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare = global.TacticalWarfare || {};
    const EventBus = TacticalWarfare.EventBus || global.EventBus || null;
    const Events = TacticalWarfare.Events || {};
    const GameState = TacticalWarfare.GameState || global.GameState || null;

    function clamp(v, minVal, maxVal) {
        if (typeof v !== 'number' || Number.isNaN(v)) return minVal;
        if (v < minVal) return minVal;
        if (v > maxVal) return maxVal;
        return v;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function smoothstep(edge0, edge1, x) {
        const t = clamp((x - edge0) / Math.max(0.0001, edge1 - edge0), 0, 1);
        return t * t * (3 - 2 * t);
    }

    function pulse(start, peak, end, x) {
        return smoothstep(start, peak, x) * (1.0 - smoothstep(peak, end, x));
    }

    function buildSlideTextures(THREE, texList, seedVal) {
        if (!THREE || typeof document === 'undefined') {
            return { map: null, normalMap: null, roughnessMap: null };
        }
        const size = 256;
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

        let seed = (seedVal || 71601) >>> 0;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        const cImg = cCtx.createImageData(size, size);
        const rImg = rCtx.createImageData(size, size);
        const hGrid = new Float32Array(size * size);

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = y * size + x;
                const microGrain = (rand() - 0.5) * 9.0;
                const oxidePatch =
                    Math.sin(x * 0.045 + y * 0.035) * 14.0 +
                    Math.cos(x * 0.11 - y * 0.08) * 9.0 +
                    Math.sin(x * 0.23 + y * 0.19) * 5.0;

                const isFrontSerration = x >= 26 && x <= 74 && y >= 54 && y <= 148 && (x % 4 === 0);
                const isRearSerration = x >= 164 && x <= 228 && y >= 54 && y <= 148 && (x % 4 === 0);
                const serrationHit = isFrontSerration || isRearSerration;

                const isEdgeWear =
                    y <= 22 || y >= size - 22 ||
                    (y >= 46 && y <= 52) || (y >= 150 && y <= 156);

                let baseR = 44 + microGrain + oxidePatch * 0.55;
                let baseG = 47 + microGrain + oxidePatch * 0.62;
                let baseB = 51 + microGrain + oxidePatch * 0.50;

                if (oxidePatch > 12.0) {
                    baseR += 10;
                    baseG += 12;
                    baseB += 9;
                }

                if (serrationHit) {
                    baseR -= 16;
                    baseG -= 16;
                    baseB -= 15;
                }

                if (isEdgeWear) {
                    const edgeFactor = clamp((Math.sin(x * 0.09) * 0.5 + 0.5) + (rand() - 0.35) * 0.6, 0, 1);
                    baseR = lerp(baseR, 118, edgeFactor * 0.65);
                    baseG = lerp(baseG, 122, edgeFactor * 0.65);
                    baseB = lerp(baseB, 126, edgeFactor * 0.65);
                }

                const o = idx * 4;
                cImg.data[o] = clamp(baseR, 16, 175);
                cImg.data[o + 1] = clamp(baseG, 16, 178);
                cImg.data[o + 2] = clamp(baseB, 18, 182);
                cImg.data[o + 3] = 255;

                let hVal = 0.50 + (rand() - 0.5) * 0.08;
                if (serrationHit) hVal -= 0.36;
                if (isEdgeWear) hVal += 0.14;
                hVal += oxidePatch * 0.004;
                hGrid[idx] = clamp(hVal, 0, 1);

                let rough = 0.36 - oxidePatch * 0.008;
                if (serrationHit) rough += 0.14;
                if (isEdgeWear) rough -= 0.10;
                const rByte = clamp(rough * 255, 45, 235);
                rImg.data[o] = rByte;
                rImg.data[o + 1] = rByte;
                rImg.data[o + 2] = rByte;
                rImg.data[o + 3] = 255;
            }
        }

        const nImg = nCtx.createImageData(size, size);
        const strength = 4.2;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = y * size + x;
                const hL = hGrid[y * size + Math.max(0, x - 1)];
                const hR = hGrid[y * size + Math.min(size - 1, x + 1)];
                const hU = hGrid[Math.max(0, y - 1) * size + x];
                const hD = hGrid[Math.min(size - 1, y + 1) * size + x];

                let nx = -(hR - hL) * strength;
                let ny = -(hD - hU) * strength;
                let nz = 1.0;
                const invLen = 1.0 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0);
                nx *= invLen;
                ny *= invLen;
                nz *= invLen;

                const o = idx * 4;
                nImg.data[o] = clamp((nx * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 1] = clamp((ny * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 2] = clamp((nz * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 3] = 255;
            }
        }

        cCtx.putImageData(cImg, 0, 0);
        nCtx.putImageData(nImg, 0, 0);
        rCtx.putImageData(rImg, 0, 0);

        const map = new THREE.CanvasTexture(cCanvas);
        const normalMap = new THREE.CanvasTexture(nCanvas);
        const roughnessMap = new THREE.CanvasTexture(rCanvas);

        if (THREE.SRGBColorSpace) {
            map.colorSpace = THREE.SRGBColorSpace;
        }
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
        roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

        texList.push(map, normalMap, roughnessMap);
        return { map: map, normalMap: normalMap, roughnessMap: roughnessMap };
    }

    function buildGripAntiSlipTextures(THREE, texList, seedVal) {
        if (!THREE || typeof document === 'undefined') {
            return { map: null, normalMap: null, roughnessMap: null };
        }
        const size = 256;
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

        let seed = (seedVal || 71602) >>> 0;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        const cImg = cCtx.createImageData(size, size);
        const rImg = rCtx.createImageData(size, size);
        const hGrid = new Float32Array(size * size);

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = y * size + x;
                const d1 = ((x + y) % 8) < 3;
                const d2 = ((x - y + 256) % 8) < 3;
                const isDiamond = d1 && d2;
                const isGroove = ((x + y) % 8 === 3) || ((x - y + 256) % 8 === 3);
                const patina = Math.sin(x * 0.08) * Math.cos(y * 0.07) * 8.0 + (rand() - 0.5) * 7.0;

                let shade = 30 + patina;
                let hVal = 0.45;
                let rough = 0.78;

                if (isDiamond) {
                    shade = 46 + patina * 0.6;
                    hVal = 0.92;
                    rough = 0.64;
                } else if (isGroove) {
                    shade = 18;
                    hVal = 0.12;
                    rough = 0.88;
                }

                const o = idx * 4;
                cImg.data[o] = clamp(shade, 12, 120);
                cImg.data[o + 1] = clamp(shade + 1, 12, 122);
                cImg.data[o + 2] = clamp(shade + 2, 12, 124);
                cImg.data[o + 3] = 255;

                hGrid[idx] = hVal;
                const rByte = clamp(rough * 255, 80, 245);
                rImg.data[o] = rByte;
                rImg.data[o + 1] = rByte;
                rImg.data[o + 2] = rByte;
                rImg.data[o + 3] = 255;
            }
        }

        const nImg = nCtx.createImageData(size, size);
        const strength = 5.2;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = y * size + x;
                const hL = hGrid[y * size + Math.max(0, x - 1)];
                const hR = hGrid[y * size + Math.min(size - 1, x + 1)];
                const hU = hGrid[Math.max(0, y - 1) * size + x];
                const hD = hGrid[Math.min(size - 1, y + 1) * size + x];

                let nx = -(hR - hL) * strength;
                let ny = -(hD - hU) * strength;
                let nz = 1.0;
                const invLen = 1.0 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0);
                nx *= invLen;
                ny *= invLen;
                nz *= invLen;

                const o = idx * 4;
                nImg.data[o] = clamp((nx * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 1] = clamp((ny * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 2] = clamp((nz * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 3] = 255;
            }
        }

        cCtx.putImageData(cImg, 0, 0);
        nCtx.putImageData(nImg, 0, 0);
        rCtx.putImageData(rImg, 0, 0);

        const map = new THREE.CanvasTexture(cCanvas);
        const normalMap = new THREE.CanvasTexture(nCanvas);
        const roughnessMap = new THREE.CanvasTexture(rCanvas);

        if (THREE.SRGBColorSpace) {
            map.colorSpace = THREE.SRGBColorSpace;
        }
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
        roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
        map.repeat.set(3, 3);
        normalMap.repeat.set(3, 3);
        roughnessMap.repeat.set(3, 3);

        texList.push(map, normalMap, roughnessMap);
        return { map: map, normalMap: normalMap, roughnessMap: roughnessMap };
    }

    function buildOxidizedFrameTextures(THREE, texList, seedVal) {
        if (!THREE || typeof document === 'undefined') {
            return { map: null, normalMap: null, roughnessMap: null };
        }
        const size = 128;
        const cCanvas = document.createElement('canvas');
        cCanvas.width = size;
        cCanvas.height = size;
        const cCtx = cCanvas.getContext('2d');

        const nCanvas = document.createElement('canvas');
        nCanvas.width = size;
        nCanvas.height = size;
        const nCtx = nCanvas.getContext('2d');

        if (!cCtx || !nCtx) {
            return { map: null, normalMap: null, roughnessMap: null };
        }

        let seed = (seedVal || 71603) >>> 0;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        const cImg = cCtx.createImageData(size, size);
        const nImg = nCtx.createImageData(size, size);
        const hGrid = new Float32Array(size * size);

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = y * size + x;
                const speck = (rand() - 0.5) * 10;
                const ox = Math.sin(x * 0.12 + y * 0.07) * 16 + Math.cos(x * 0.25 - y * 0.17) * 9;
                const r = clamp(42 + ox * 0.75 + speck, 18, 130);
                const g = clamp(44 + ox * 0.80 + speck, 18, 132);
                const b = clamp(40 + ox * 0.55 + speck, 18, 124);

                const o = idx * 4;
                cImg.data[o] = r;
                cImg.data[o + 1] = g;
                cImg.data[o + 2] = b;
                cImg.data[o + 3] = 255;

                hGrid[idx] = clamp(0.5 + ox * 0.008 + speck * 0.01, 0, 1);
            }
        }

        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const idx = y * size + x;
                const hL = hGrid[y * size + Math.max(0, x - 1)];
                const hR = hGrid[y * size + Math.min(size - 1, x + 1)];
                const hU = hGrid[Math.max(0, y - 1) * size + x];
                const hD = hGrid[Math.min(size - 1, y + 1) * size + x];
                let nx = -(hR - hL) * 3.5;
                let ny = -(hD - hU) * 3.5;
                let nz = 1.0;
                const invLen = 1.0 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0);
                nx *= invLen;
                ny *= invLen;
                nz *= invLen;
                const o = idx * 4;
                nImg.data[o] = clamp((nx * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 1] = clamp((ny * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 2] = clamp((nz * 0.5 + 0.5) * 255, 0, 255);
                nImg.data[o + 3] = 255;
            }
        }

        cCtx.putImageData(cImg, 0, 0);
        nCtx.putImageData(nImg, 0, 0);

        const map = new THREE.CanvasTexture(cCanvas);
        const normalMap = new THREE.CanvasTexture(nCanvas);
        if (THREE.SRGBColorSpace) {
            map.colorSpace = THREE.SRGBColorSpace;
        }
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
        texList.push(map, normalMap);
        return { map: map, normalMap: normalMap };
    }

    function createX16ModelGroup(THREE, disposeList) {
        const root = new THREE.Group();
        root.name = 'WeaponX16Root';

        const weaponGroup = new THREE.Group();
        weaponGroup.name = 'X16WeaponGroup';
        root.add(weaponGroup);

        const slideTex = buildSlideTextures(THREE, disposeList, 71601);
        const gripTex = buildGripAntiSlipTextures(THREE, disposeList, 71602);
        const frameTex = buildOxidizedFrameTextures(THREE, disposeList, 71603);

        const slideMat = new THREE.MeshStandardMaterial({
            color: 0x3a3f45,
            map: slideTex.map,
            normalMap: slideTex.normalMap,
            normalScale: new THREE.Vector2(1.6, 1.6),
            roughnessMap: slideTex.roughnessMap,
            metalness: 0.78,
            roughness: 0.42
        });

        const oxideMat = new THREE.MeshStandardMaterial({
            color: 0x474a46,
            map: frameTex.map,
            normalMap: frameTex.normalMap,
            normalScale: new THREE.Vector2(1.35, 1.35),
            metalness: 0.52,
            roughness: 0.66
        });

        const gripMat = new THREE.MeshStandardMaterial({
            color: 0x222427,
            map: gripTex.map,
            normalMap: gripTex.normalMap,
            normalScale: new THREE.Vector2(1.85, 1.85),
            roughnessMap: gripTex.roughnessMap,
            metalness: 0.14,
            roughness: 0.78
        });

        const steelMat = new THREE.MeshStandardMaterial({
            color: 0x8d939b,
            normalMap: frameTex.normalMap,
            normalScale: new THREE.Vector2(0.9, 0.9),
            metalness: 0.90,
            roughness: 0.26
        });

        const sightMat = new THREE.MeshStandardMaterial({
            color: 0x1b1d20,
            roughnessMap: gripTex.roughnessMap,
            metalness: 0.45,
            roughness: 0.55
        });

        const tritiumMat = new THREE.MeshStandardMaterial({
            color: 0x99ffb8,
            emissive: 0x39e67a,
            emissiveIntensity: 0.75,
            roughness: 0.25,
            metalness: 0.1
        });

        disposeList.push(slideMat, oxideMat, gripMat, steelMat, sightMat, tritiumMat);

        const registerGeo = (geo) => {
            disposeList.push(geo);
            return geo;
        };

        const frameGeo = registerGeo(new THREE.BoxGeometry(0.032, 0.024, 0.172));
        const frameMesh = new THREE.Mesh(frameGeo, oxideMat);
        frameMesh.position.set(0, -0.012, -0.072);
        weaponGroup.add(frameMesh);

        const railGeo = registerGeo(new THREE.BoxGeometry(0.028, 0.009, 0.068));
        for (let r = 0; r < 5; r++) {
            const railRib = new THREE.Mesh(railGeo, slideMat);
            railRib.scale.z = 0.12;
            railRib.position.set(0, -0.025, -0.105 - r * 0.013);
            weaponGroup.add(railRib);
        }

        const triggerGuardGeo = registerGeo(new THREE.BoxGeometry(0.024, 0.008, 0.056));
        const triggerGuardFrontGeo = registerGeo(new THREE.BoxGeometry(0.024, 0.022, 0.008));
        const tgBottom = new THREE.Mesh(triggerGuardGeo, oxideMat);
        tgBottom.position.set(0, -0.042, -0.054);
        const tgFront = new THREE.Mesh(triggerGuardFrontGeo, oxideMat);
        tgFront.position.set(0, -0.032, -0.080);
        weaponGroup.add(tgBottom, tgFront);

        const triggerGeo = registerGeo(new THREE.BoxGeometry(0.007, 0.022, 0.012));
        const triggerMesh = new THREE.Mesh(triggerGeo, steelMat);
        triggerMesh.position.set(0, -0.029, -0.042);
        triggerMesh.rotation.x = 0.24;
        weaponGroup.add(triggerMesh);

        const gripCoreGeo = registerGeo(new THREE.BoxGeometry(0.031, 0.098, 0.046));
        const gripGroup = new THREE.Group();
        gripGroup.position.set(0, -0.020, -0.014);
        gripGroup.rotation.x = -0.26;
        weaponGroup.add(gripGroup);

        const gripCore = new THREE.Mesh(gripCoreGeo, oxideMat);
        gripCore.position.set(0, -0.048, 0);
        gripGroup.add(gripCore);

        const sidePanelGeo = registerGeo(new THREE.BoxGeometry(0.005, 0.078, 0.034));
        for (let s = -1; s <= 1; s += 2) {
            const panel = new THREE.Mesh(sidePanelGeo, gripMat);
            panel.position.set(s * 0.0165, -0.048, 0.001);
            gripGroup.add(panel);
        }

        const gripRibGeo = registerGeo(new THREE.BoxGeometry(0.035, 0.003, 0.042));
        for (let g = 0; g < 11; g++) {
            const rib = new THREE.Mesh(gripRibGeo, gripMat);
            rib.position.set(0, -0.014 - g * 0.0068, 0.002);
            rib.rotation.x = -0.12;
            gripGroup.add(rib);
        }

        const slideGroup = new THREE.Group();
        slideGroup.name = 'X16SlideGroup';
        slideGroup.position.set(0, 0.007, -0.076);
        weaponGroup.add(slideGroup);

        const slideBodyGeo = registerGeo(new THREE.BoxGeometry(0.035, 0.028, 0.178));
        const slideBody = new THREE.Mesh(slideBodyGeo, slideMat);
        slideGroup.add(slideBody);

        const bevelGeo = registerGeo(new THREE.BoxGeometry(0.027, 0.007, 0.176));
        const topBevel = new THREE.Mesh(bevelGeo, oxideMat);
        topBevel.position.set(0, 0.0145, 0);
        slideGroup.add(topBevel);

        const serrationGeo = registerGeo(new THREE.BoxGeometry(0.037, 0.016, 0.0022));
        for (let i = 0; i < 9; i++) {
            const rearGroove = new THREE.Mesh(serrationGeo, sightMat);
            rearGroove.position.set(0, 0.001, 0.076 - i * 0.0055);
            slideGroup.add(rearGroove);

            const frontGroove = new THREE.Mesh(serrationGeo, sightMat);
            frontGroove.position.set(0, 0.001, -0.044 - i * 0.0055);
            slideGroup.add(frontGroove);
        }

        const portGeo = registerGeo(new THREE.BoxGeometry(0.006, 0.015, 0.028));
        const ejectionPort = new THREE.Mesh(portGeo, sightMat);
        ejectionPort.position.set(0.0165, 0.003, 0.024);
        slideGroup.add(ejectionPort);

        const rearSightLeftGeo = registerGeo(new THREE.BoxGeometry(0.011, 0.011, 0.014));
        const rearSightRightGeo = registerGeo(new THREE.BoxGeometry(0.011, 0.011, 0.014));
        const rearSightBaseGeo = registerGeo(new THREE.BoxGeometry(0.031, 0.005, 0.016));
        const dotGeo = registerGeo(new THREE.SphereGeometry(0.0020, 8, 8));

        const rsBase = new THREE.Mesh(rearSightBaseGeo, sightMat);
        rsBase.position.set(0, 0.016, 0.078);
        const rsLeft = new THREE.Mesh(rearSightLeftGeo, sightMat);
        rsLeft.position.set(-0.0095, 0.022, 0.078);
        const rsRight = new THREE.Mesh(rearSightRightGeo, sightMat);
        rsRight.position.set(0.0095, 0.022, 0.078);
        const rsDotL = new THREE.Mesh(dotGeo, tritiumMat);
        rsDotL.position.set(-0.0095, 0.023, 0.085);
        const rsDotR = new THREE.Mesh(dotGeo, tritiumMat);
        rsDotR.position.set(0.0095, 0.023, 0.085);
        slideGroup.add(rsBase, rsLeft, rsRight, rsDotL, rsDotR);

        const frontSightGeo = registerGeo(new THREE.BoxGeometry(0.006, 0.011, 0.010));
        const fsMesh = new THREE.Mesh(frontSightGeo, sightMat);
        fsMesh.position.set(0, 0.021, -0.078);
        const fsDot = new THREE.Mesh(dotGeo, tritiumMat);
        fsDot.position.set(0, 0.023, -0.073);
        slideGroup.add(fsMesh, fsDot);

        const barrelGeo = registerGeo(new THREE.CylinderGeometry(0.0078, 0.0078, 0.036, 14));
        barrelGeo.rotateX(Math.PI * 0.5);
        const barrelMesh = new THREE.Mesh(barrelGeo, steelMat);
        barrelMesh.position.set(0, 0.006, -0.168);
        weaponGroup.add(barrelMesh);

        const magGroup = new THREE.Group();
        magGroup.name = 'X16MagazineGroup';
        gripGroup.add(magGroup);

        const magBodyGeo = registerGeo(new THREE.BoxGeometry(0.027, 0.094, 0.038));
        const magBody = new THREE.Mesh(magBodyGeo, oxideMat);
        magBody.position.set(0, -0.052, 0.001);
        magGroup.add(magBody);

        const basePlateGeo = registerGeo(new THREE.BoxGeometry(0.034, 0.012, 0.048));
        const basePlate = new THREE.Mesh(basePlateGeo, gripMat);
        basePlate.position.set(0, -0.102, 0.001);
        magGroup.add(basePlate);

        const baseRibGeo = registerGeo(new THREE.BoxGeometry(0.036, 0.0025, 0.044));
        for (let b = 0; b < 3; b++) {
            const bRib = new THREE.Mesh(baseRibGeo, steelMat);
            bRib.position.set(0, -0.105 + b * 0.0035, 0.001);
            magGroup.add(bRib);
        }

        return {
            root: root,
            weaponGroup: weaponGroup,
            slideGroup: slideGroup,
            magGroup: magGroup
        };
    }

    class WeaponPistolX16Controller {
        constructor() {
            this.THREE = null;
            this.parentGroup = null;
            this.scene = null;
            this.visible = false;
            this.isAiming = false;
            this.isSprinting = false;
            this._isReloading = false;
            this._reloadDuration = 1.28;
            this._reloadTimer = 0;
            this._reloadProgress = 0;

            this._recoilKick = 0;
            this._recoilPitch = 0;
            this._recoilYaw = 0;
            this._recoilRoll = 0;
            this._slideBlowback = 0;
            this._aimBlend = 0;
            this._walkBlend = 0;
            this._walkCycle = 0;
            this._sprintBlend = 0;
            this._sprintCycle = 0;
            this._elapsed = 0;

            this._disposables = [];
            this._unsubs = [];
            this.rootGroup = null;
            this.weaponBodyGroup = null;
            this.slideGroup = null;
            this.magGroup = null;

            this._basePos = { x: 0.195, y: -0.148, z: -0.365 };
            this._baseRot = { x: 0.04, y: -0.05, z: 0.18 };
            this._adsPos = { x: 0.0, y: -0.029, z: -0.258 };
            this._adsRot = { x: 0.0, y: 0.0, z: 0.0 };

            this._bindEvents();
        }

        _bindEvents() {
            if (!EventBus || typeof EventBus.on !== 'function') return;

            const fireEvt = Events.WEAPON_FIRED || Events.WEAPON_FIRE || 'weapon:fired';
            const reloadStartEvt = Events.RELOAD_STARTED || Events.WEAPON_RELOAD_START || 'reload:started';
            const reloadEndEvt = Events.RELOAD_FINISH || Events.RELOAD_COMPLETE || 'reload:complete';
            const switchEvt = Events.WEAPON_SWITCHED || Events.WEAPON_EQUIP || 'weapon:switched';

            this._unsubs.push(
                EventBus.on(fireEvt, (payload) => {
                    const id = payload && (payload.weaponId || payload.id || payload.weaponKey);
                    if (!id || String(id).toUpperCase().indexOf('X16') !== -1 || String(id).toUpperCase().indexOf('PISTOL') !== -1) {
                        this.triggerFire();
                    }
                })
            );

            this._unsubs.push(
                EventBus.on(reloadStartEvt, (payload) => {
                    const id = payload && (payload.weaponId || payload.id || payload.weaponKey);
                    if (!id || String(id).toUpperCase().indexOf('X16') !== -1 || String(id).toUpperCase().indexOf('PISTOL') !== -1) {
                        const dur = payload && typeof payload.duration === 'number' && payload.duration > 0.2
                            ? payload.duration
                            : 1.28;
                        this.setReloading(true, dur);
                    }
                })
            );

            this._unsubs.push(
                EventBus.on(reloadEndEvt, () => {
                    this.setReloading(false);
                })
            );

            this._unsubs.push(
                EventBus.on(switchEvt, (payload) => {
                    const raw = payload && (payload.weaponKey || payload.weaponId || payload.id);
                    if (raw) {
                        const isX16 = String(raw).toUpperCase().indexOf('X16') !== -1 || String(raw).toUpperCase().indexOf('PISTOL') !== -1;
                        this.setVisible(isX16);
                    }
                })
            );
        }

        init(options) {
            const opts = options || {};
            const THREE = global.THREE || (TacticalWarfare && TacticalWarfare.THREE) || null;
            if (!THREE) return this;

            this.THREE = THREE;
            this.scene = opts.scene || this.scene;
            const nextParent = opts.parentGroup || opts.camera || this.scene || null;

            if (!this.rootGroup) {
                const built = createX16ModelGroup(THREE, this._disposables);
                this.rootGroup = built.root;
                this.weaponBodyGroup = built.weaponGroup;
                this.slideGroup = built.slideGroup;
                this.magGroup = built.magGroup;
            }

            if (nextParent && this.rootGroup.parent !== nextParent) {
                if (this.rootGroup.parent) {
                    this.rootGroup.parent.remove(this.rootGroup);
                }
                nextParent.add(this.rootGroup);
                this.parentGroup = nextParent;
            }

            if (typeof opts.visible === 'boolean') {
                this.setVisible(opts.visible);
            }

            return this;
        }

        setVisible(visible) {
            this.visible = Boolean(visible);
            if (this.rootGroup) {
                this.rootGroup.visible = this.visible;
            }
        }

        setAiming(aiming) {
            this.isAiming = Boolean(aiming);
        }

        setSprinting(sprinting) {
            this.isSprinting = Boolean(sprinting);
        }

        setReloading(reloading, duration) {
            const next = Boolean(reloading);
            if (next) {
                if (!this._isReloading) {
                    this._reloadTimer = 0;
                    this._reloadProgress = 0;
                }
                this._isReloading = true;
                if (typeof duration === 'number' && duration > 0.2) {
                    this._reloadDuration = duration;
                }
            } else {
                this._isReloading = false;
                this._reloadTimer = 0;
                this._reloadProgress = 0;
            }
        }

        triggerFastDraw() {
            this._recoilKick = Math.max(this._recoilKick, 0.45);
            this._recoilPitch = Math.max(this._recoilPitch, 0.14);
            this._slideBlowback = Math.max(this._slideBlowback, 0.55);
        }

        triggerFire() {
            this._recoilKick = clamp(this._recoilKick + 1.0, 0, 1.45);
            this._recoilPitch = clamp(this._recoilPitch + 0.34, 0, 0.52);
            this._recoilYaw = clamp(this._recoilYaw + (Math.random() - 0.5) * 0.14, -0.22, 0.22);
            this._recoilRoll = clamp(this._recoilRoll + (Math.random() - 0.5) * 0.24, -0.34, 0.34);
            this._slideBlowback = 1.0;

            if (TacticalWarfare.CameraRigShake && typeof TacticalWarfare.CameraRigShake.addShake === 'function') {
                TacticalWarfare.CameraRigShake.addShake(this.isAiming ? 0.16 : 0.24);
            }
        }

        update(deltaSeconds, bobArg) {
            if (!this.rootGroup || !this.weaponBodyGroup) return;

            if (!this.visible) {
                this.rootGroup.visible = false;
                return;
            }
            this.rootGroup.visible = true;

            const dt = clamp(typeof deltaSeconds === 'number' ? deltaSeconds : 0.016, 0.0001, 0.1);
            this._elapsed += dt;

            let gsMoving = null;
            let gsSpeedRatio = null;

            if (GameState && typeof GameState.get === 'function') {
                const gsAim = GameState.get('weapons.isAiming', null);
                if (typeof gsAim === 'boolean') this.isAiming = gsAim;

                const gsSprint = GameState.get('player.isSprinting', null);
                if (typeof gsSprint === 'boolean') this.isSprinting = gsSprint;

                const movingVal = GameState.get('player.isMoving', null);
                if (typeof movingVal === 'boolean') gsMoving = movingVal;

                const speedVal = GameState.get('player.speedRatio', null);
                if (typeof speedVal === 'number' && !Number.isNaN(speedVal)) gsSpeedRatio = clamp(speedVal, 0, 1.5);

                const gsReload = GameState.get('weapons.isReloading', null);
                if (typeof gsReload === 'boolean' && gsReload !== this._isReloading) {
                    this.setReloading(gsReload);
                }

                const gsProg = GameState.get('weapons.reloadProgress', null);
                if (this._isReloading && typeof gsProg === 'number') {
                    this._reloadProgress = clamp(gsProg, 0, 1);
                }
            }

            if (this._isReloading) {
                this._reloadTimer += dt;
                const autoProg = clamp(this._reloadTimer / Math.max(0.2, this._reloadDuration), 0, 1);
                if (autoProg > this._reloadProgress) {
                    this._reloadProgress = autoProg;
                }
                if (this._reloadProgress >= 1.0) {
                    this.setReloading(false);
                }
            }

            const bobX = bobArg && typeof bobArg.x === 'number' ? bobArg.x : 0;
            const bobY = bobArg && typeof bobArg.y === 'number' ? bobArg.y : 0;
            const bobMag = Math.hypot(bobX, bobY);

            const inferredMoving = (typeof gsMoving === 'boolean' ? gsMoving : false)
                || (typeof gsSpeedRatio === 'number' ? gsSpeedRatio > 0.05 : false)
                || (bobMag > 0.00012);

            const aimTarget = (this.isAiming && !this._isReloading) ? 1.0 : 0.0;
            this._aimBlend = lerp(this._aimBlend, aimTarget, clamp(1.0 - Math.exp(-20.0 * dt), 0, 1));

            const sprintTarget = (this.isSprinting && inferredMoving && !this._isReloading && this._aimBlend < 0.35) ? 1.0 : 0.0;
            this._sprintBlend = lerp(this._sprintBlend, sprintTarget, clamp(1.0 - Math.exp(-5.5 * dt), 0, 1));

            const walkTarget = (inferredMoving && !this.isSprinting && !this._isReloading) ? 1.0 : 0.0;
            this._walkBlend = lerp(this._walkBlend, walkTarget, clamp(1.0 - Math.exp(-10.0 * dt), 0, 1));

            if (this._walkBlend > 0.005) {
                const speedFactor = typeof gsSpeedRatio === 'number' && gsSpeedRatio > 0.05
                    ? clamp(gsSpeedRatio, 0.45, 1.15)
                    : clamp(0.65 + bobMag * 18.0, 0.65, 1.05);
                this._walkCycle += dt * 7.8 * speedFactor;
            }

            if (this._sprintBlend > 0.005) {
                this._sprintCycle += dt * 4.4;
            }

            this._recoilKick = lerp(this._recoilKick, 0, clamp(1.0 - Math.exp(-18.0 * dt), 0, 1));
            this._recoilPitch = lerp(this._recoilPitch, 0, clamp(1.0 - Math.exp(-15.0 * dt), 0, 1));
            this._recoilYaw = lerp(this._recoilYaw, 0, clamp(1.0 - Math.exp(-16.0 * dt), 0, 1));
            this._recoilRoll = lerp(this._recoilRoll, 0, clamp(1.0 - Math.exp(-16.0 * dt), 0, 1));
            this._slideBlowback = lerp(this._slideBlowback, 0, clamp(1.0 - Math.exp(-36.0 * dt), 0, 1));

            const aim = this._aimBlend;
            const walk = this._walkBlend * (1.0 - aim * 0.78);
            const spr = this._sprintBlend;

            const idleBreathY = Math.sin(this._elapsed * 2.1) * 0.0014 * (1.0 - aim * 0.75);
            const idleBreathRoll = Math.cos(this._elapsed * 1.6) * 0.004 * (1.0 - aim * 0.75);

            let posX = lerp(this._basePos.x, this._adsPos.x, aim) + bobX * (1.0 - aim * 0.85);
            let posY = lerp(this._basePos.y, this._adsPos.y, aim) + bobY * (1.0 - aim * 0.85) + idleBreathY;
            let posZ = lerp(this._basePos.z, this._adsPos.z, aim);

            let rotX = lerp(this._baseRot.x, this._adsRot.x, aim);
            let rotY = lerp(this._baseRot.y, this._adsRot.y, aim);
            let rotZ = lerp(this._baseRot.z, this._adsRot.z, aim) + idleBreathRoll;

            if (walk > 0.001) {
                const stepSin = Math.sin(this._walkCycle);
                const stepDouble = Math.sin(this._walkCycle * 2.0);
                posX += walk * (stepSin * 0.0055);
                posY += walk * (Math.abs(stepSin) * 0.0045 + stepDouble * 0.0012);
                posZ += walk * (stepDouble * 0.0025);

                rotX += walk * (stepDouble * 0.014);
                rotY += walk * (stepSin * 0.018);
                rotZ += walk * (-stepSin * 0.022);
            }

            if (spr > 0.001) {
                const waveMain = Math.sin(this._sprintCycle);
                const waveArc = Math.sin(this._sprintCycle * 2.0);
                const swayX = waveMain * 0.034;
                const arcY = (1.0 - Math.abs(waveMain)) * 0.018 + waveArc * 0.004;
                const swingPitch = waveMain * 0.11;
                const swingYaw = waveMain * 0.17;
                const swingRoll = -waveMain * 0.12;

                posX += spr * (-0.0125 + swayX);
                posY += spr * (0.009 + arcY);
                posZ += spr * (0.010 + Math.cos(this._sprintCycle) * 0.009);

                rotX += spr * (-0.09 + swingPitch);
                rotY += spr * (0.18 + swingYaw);
                rotZ += spr * (-0.07 + swingRoll);
            }

            const recoilScale = lerp(1.0, 0.65, aim);
            posX += this._recoilYaw * 0.045 * recoilScale;
            posY += this._recoilKick * 0.024 * recoilScale;
            posZ += this._recoilKick * 0.068 * recoilScale;

            rotX += this._recoilPitch * recoilScale;
            rotY += this._recoilYaw * 0.85 * recoilScale;
            rotZ += this._recoilRoll * recoilScale;

            let magOffsetY = 0;
            let magOffsetZ = 0;
            let magRotX = 0;
            let magRotZ = 0;
            let slideLockBack = 0;

            if (this._isReloading) {
                const p = this._reloadProgress;
                const highHoldEnv = smoothstep(0.02, 0.22, p) * (1.0 - smoothstep(0.76, 0.98, p));
                const ejectPulse = pulse(0.14, 0.30, 0.48, p);
                const insertPulse = pulse(0.50, 0.70, 0.86, p);
                const rackPulse = pulse(0.78, 0.87, 0.96, p);

                posX = lerp(posX, 0.142, highHoldEnv) - ejectPulse * 0.010 + insertPulse * 0.008;
                posY = lerp(posY, 0.008, highHoldEnv) + ejectPulse * 0.014 - insertPulse * 0.008;
                posZ = lerp(posZ, -0.340, highHoldEnv);

                rotX = lerp(rotX, 0.56, highHoldEnv) - ejectPulse * 0.06 + insertPulse * 0.05;
                rotY = lerp(rotY, 0.42, highHoldEnv) + ejectPulse * 0.08;
                rotZ = lerp(rotZ, -0.34, highHoldEnv) - ejectPulse * 0.08 + insertPulse * 0.06;

                magOffsetY = -ejectPulse * 0.125 + insertPulse * 0.010;
                magOffsetZ = ejectPulse * 0.048;
                magRotX = ejectPulse * 0.36;
                magRotZ = ejectPulse * -0.18;

                slideLockBack = Math.max(
                    smoothstep(0.18, 0.30, p) * (1.0 - smoothstep(0.74, 0.84, p)),
                    rackPulse
                );
            }

            this.rootGroup.position.set(0, 0, 0);
            this.rootGroup.rotation.set(0, 0, 0);

            this.weaponBodyGroup.position.set(posX, posY, posZ);
            this.weaponBodyGroup.rotation.set(rotX, rotY, rotZ);

            if (this.slideGroup) {
                const slideZ = clamp(this._slideBlowback * 0.036 + slideLockBack * 0.032, 0, 0.038);
                this.slideGroup.position.z = -0.076 + slideZ;
            }

            if (this.magGroup) {
                this.magGroup.position.set(0, magOffsetY, magOffsetZ);
                this.magGroup.rotation.set(magRotX, 0, magRotZ);
            }
        }

        dispose() {
            for (let i = 0; i < this._unsubs.length; i++) {
                if (typeof this._unsubs[i] === 'function') {
                    this._unsubs[i]();
                }
            }
            this._unsubs = [];

            if (this.rootGroup && this.rootGroup.parent) {
                this.rootGroup.parent.remove(this.rootGroup);
            }

            for (let i = 0; i < this._disposables.length; i++) {
                const item = this._disposables[i];
                if (item && typeof item.dispose === 'function') {
                    item.dispose();
                }
            }
            this._disposables = [];
            this.rootGroup = null;
            this.weaponBodyGroup = null;
            this.slideGroup = null;
            this.magGroup = null;
        }
    }

    const x16Instance = new WeaponPistolX16Controller();

    const moduleExport = {
        WeaponPistolX16Controller: WeaponPistolX16Controller,
        instance: x16Instance,
        init: (opts) => x16Instance.init(opts),
        update: (dt, bob) => x16Instance.update(dt, bob),
        setVisible: (v) => x16Instance.setVisible(v),
        setAiming: (a) => x16Instance.setAiming(a),
        setSprinting: (s) => x16Instance.setSprinting(s),
        setReloading: (r, d) => x16Instance.setReloading(r, d),
        triggerFire: () => x16Instance.triggerFire(),
        triggerFastDraw: () => x16Instance.triggerFastDraw(),
        dispose: () => x16Instance.dispose()
    };

    TacticalWarfare.WeaponPistolX16 = moduleExport;
    TacticalWarfare.WeaponX16 = moduleExport;
    TacticalWarfare.X16 = moduleExport;

    if (typeof TacticalWarfare.registerModule === 'function') {
        TacticalWarfare.registerModule('17_weapon_pistol_x16', moduleExport);
    }
})(typeof window !== 'undefined' ? window : globalThis);
