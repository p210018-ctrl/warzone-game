(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('17_weapon_pistol_x16.js must load after 01_event_bus_state.js');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    const MAX_MAG_ROUNDS = 17;
    const MAX_SHELL_CASINGS = 16;
    const MAX_SPARK_PARTICLES = 24;
    const X16_MODEL_SCALE = 1.42;

    const X16_SPECS = Object.freeze({
        id: 'X16',
        displayName: 'X16 Sidearm',
        hipPosition: { x: 0.135, y: -0.158, z: -0.29 },
        hipRotation: { x: 0.04, y: 0.06, z: 0.16 },
        adsPosition: { x: 0.0, y: -0.052, z: -0.27 },
        adsRotation: { x: 0.0, y: 0.0, z: 0.0 },
        sprintPosition: { x: 0.165, y: -0.185, z: -0.27 },
        sprintRotation: { x: -0.16, y: 0.18, z: 0.24 },
        muzzleLocalOffset: { x: 0.0, y: 0.014, z: -0.225 },
        ejectionPortOffset: { x: 0.016, y: 0.016, z: -0.068 },
        slideRestZ: -0.078,
        slideBlowbackZ: -0.042,
        slideLockZ: -0.044,
        recoilKickZ: 0.036,
        recoilKickY: 0.016,
        recoilPitch: 0.085,
        recoilYaw: 0.022,
        recoilRoll: 0.048,
        fastDrawDuration: 0.28
    });

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function smoothstep(edge0, edge1, x) {
        const t = clamp((x - edge0) / Math.max(0.0001, edge1 - edge0), 0, 1);
        return t * t * (3 - 2 * t);
    }

    function spearCycleWave(phase) {
        const s = Math.sin(phase);
        const sign = s >= 0 ? 1 : -1;
        return sign * Math.pow(Math.abs(s), 0.72) * 0.5 + 0.5;
    }

    function createBrushedMetalTextureSet(THREE, opts) {
        if (!THREE || typeof document === 'undefined') {
            return { map: null, roughnessMap: null };
        }
        const cfg = opts || {};
        const size = 256;
        const cCanvas = document.createElement('canvas');
        cCanvas.width = size;
        cCanvas.height = size;
        const cCtx = cCanvas.getContext('2d');

        const rCanvas = document.createElement('canvas');
        rCanvas.width = size;
        rCanvas.height = size;
        const rCtx = rCanvas.getContext('2d');

        if (!cCtx || !rCtx) {
            return { map: null, roughnessMap: null };
        }

        let seed = (cfg.seed || 7711) >>> 0;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        const baseRgb = cfg.baseRgb || [42, 46, 52];
        const amp = typeof cfg.amp === 'number' ? cfg.amp : 12;
        const cImg = cCtx.createImageData(size, size);
        const rImg = rCtx.createImageData(size, size);

        for (let y = 0; y < size; y++) {
            const brush = Math.sin(y * 2.1) * 3.0 + (rand() - 0.5) * amp;
            for (let x = 0; x < size; x++) {
                const fine = Math.cos(x * 0.4 + y * 0.15) * 1.8 + (rand() - 0.5) * (amp * 0.55);
                const d = brush + fine;
                const r = clamp(baseRgb[0] + d, 12, 246);
                const g = clamp(baseRgb[1] + d, 12, 246);
                const b = clamp(baseRgb[2] + d, 12, 246);

                const idx = (y * size + x) * 4;
                cImg.data[idx] = r;
                cImg.data[idx + 1] = g;
                cImg.data[idx + 2] = b;
                cImg.data[idx + 3] = 255;

                const roughVal = clamp(82 - d * 2.1, 24, 210);
                rImg.data[idx] = roughVal;
                rImg.data[idx + 1] = roughVal;
                rImg.data[idx + 2] = roughVal;
                rImg.data[idx + 3] = 255;
            }
        }

        cCtx.putImageData(cImg, 0, 0);
        rCtx.putImageData(rImg, 0, 0);

        const mapTex = new THREE.CanvasTexture(cCanvas);
        const roughTex = new THREE.CanvasTexture(rCanvas);
        if (THREE.SRGBColorSpace) {
            mapTex.colorSpace = THREE.SRGBColorSpace;
        }
        mapTex.wrapS = mapTex.wrapT = THREE.RepeatWrapping;
        roughTex.wrapS = roughTex.wrapT = THREE.RepeatWrapping;
        mapTex.repeat.set(2, 2);
        roughTex.repeat.set(2, 2);

        return { map: mapTex, roughnessMap: roughTex };
    }

    function createOxidationPatchTexture(THREE, seedVal) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        let seed = (seedVal || 7799) >>> 0;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        ctx.clearRect(0, 0, size, size);
        const lobes = [
            { x: 0.50, y: 0.50, r: 0.23, a: 0.52 },
            { x: 0.38, y: 0.46, r: 0.15, a: 0.36 },
            { x: 0.62, y: 0.54, r: 0.16, a: 0.34 }
        ];

        for (let i = 0; i < lobes.length; i++) {
            const lb = lobes[i];
            const px = (lb.x + (rand() - 0.5) * 0.04) * size;
            const py = (lb.y + (rand() - 0.5) * 0.04) * size;
            const rad = lb.r * size * (0.9 + rand() * 0.2);
            const grad = ctx.createRadialGradient(px, py, rad * 0.08, px, py, rad);
            grad.addColorStop(0.0, 'rgba(226, 232, 238, ' + lb.a.toFixed(3) + ')');
            grad.addColorStop(0.5, 'rgba(206, 214, 222, ' + (lb.a * 0.5).toFixed(3) + ')');
            grad.addColorStop(1.0, 'rgba(190, 198, 206, 0.0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(px, py, rad, 0, Math.PI * 2);
            ctx.fill();
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        return tex;
    }

    function createRedDotReticleTexture(THREE) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.clearRect(0, 0, size, size);
        const cx = size * 0.5;
        const cy = size * 0.5;

        const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, 18);
        glow.addColorStop(0.0, 'rgba(255, 52, 52, 1.0)');
        glow.addColorStop(0.35, 'rgba(255, 30, 30, 0.65)');
        glow.addColorStop(1.0, 'rgba(255, 0, 0, 0.0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(cx, cy, 18, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ff4d4d';
        ctx.beginPath();
        ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
        ctx.fill();

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        return tex;
    }

    class WeaponPistolX16 {
        constructor() {
            this.initialized = false;
            this.parentGroup = null;
            this.sceneRef = null;
            this.textureFactory = null;

            this.rootGroup = null;
            this.weaponBodyGroup = null;
            this.slideGroup = null;
            this.slideMesh = null;
            this.innerBarrelGroup = null;
            this.innerBarrelMesh = null;
            this.redDotGroup = null;
            this.redDotReticleSprite = null;
            this.weaponLightGroup = null;
            this.weaponLightLensMesh = null;
            this.weaponLightBeamMesh = null;
            this.weaponLightPoint = null;
            this.magazineGroup = null;
            this.magazineMesh = null;
            this.ammoInstancedMesh = null;

            this.thumbsForwardRigGroup = null;
            this.rightHandGroup = null;
            this.rightThumbMesh = null;
            this.rightIndexFingerMesh = null;
            this.rightMiddleFingerMesh = null;
            this.rightRingFingerMesh = null;
            this.rightPinkyFingerMesh = null;
            this.leftHandGroup = null;
            this.leftThumbMesh = null;
            this.leftIndexFingerMesh = null;
            this.leftMiddleFingerMesh = null;
            this.leftRingFingerMesh = null;
            this.leftPinkyFingerMesh = null;

            this.muzzleAnchor = null;
            this.muzzleFlashMesh = null;
            this.muzzleFlashMat = null;
            this.muzzleLight = null;

            this.sparksInstancedMesh = null;
            this.shellsInstancedMesh = null;
            this._sparks = [];
            this._shells = [];

            this._geometries = [];
            this._materials = null;
            this._textures = [];

            this._isVisible = false;
            this._isAiming = false;
            this._isSprinting = false;
            this._isReloading = false;
            this._reloadProgress = 0;
            this._reloadDuration = 1.25;
            this._reloadClock = 0;

            this._fastDrawTimer = 0;
            this._fastDrawDuration = X16_SPECS.fastDrawDuration;
            this._lastPrimaryAmmo = null;
            this._quickSwitchedFromEmptyPrimary = false;
            this._weaponLightOn = true;

            this._swayClock = 0;
            this._smoothSwayX = 0;
            this._smoothSwayY = 0;
            this._smoothSwayZ = 0;
            this._smoothSwayRotX = 0;
            this._smoothSwayRotY = 0;
            this._smoothSwayRotZ = 0;

            this._recoilPosZ = 0;
            this._recoilPosY = 0;
            this._recoilPosX = 0;
            this._recoilRotX = 0;
            this._recoilRotY = 0;
            this._recoilRotZ = 0;

            this._blowbackAmount = 0;
            this._slideLockedBack = false;
            this._flashTimer = 0;

            this._ammoCount = MAX_MAG_ROUNDS;
            this._lastRenderedAmmoCount = -1;
            this._dummyObj = null;
            this._tmpVecA = null;
            this._tmpVecB = null;
            this._tmpQuat = null;

            this._unsubscribers = [];
        }

        _resolveDefaultParent() {
            const rc = TacticalWarfare.RendererCore;
            if (!rc) return null;
            if (typeof rc.getWeaponCamera === 'function') {
                const wc = rc.getWeaponCamera();
                if (wc) return wc;
            }
            if (typeof rc.getCamera === 'function') {
                const cam = rc.getCamera();
                if (cam) return cam;
            }
            return null;
        }

        _resolveScene() {
            const rc = TacticalWarfare.RendererCore;
            if (rc && typeof rc.getScene === 'function') {
                const s = rc.getScene();
                if (s) return s;
            }
            if (this.parentGroup && this.parentGroup.isScene) return this.parentGroup;
            let cur = this.parentGroup;
            while (cur && cur.parent) {
                cur = cur.parent;
                if (cur && cur.isScene) return cur;
            }
            return null;
        }

        _resolveReloadDuration(fallback) {
            const base = typeof fallback === 'number' && fallback > 0.2 ? fallback : 1.25;
            const inspectMod = TacticalWarfare.FpReloadInspect;
            if (inspectMod) {
                const d = inspectMod.duration ?? inspectMod.reloadDuration ?? inspectMod.totalDuration;
                if (typeof d === 'number' && d > 0.2) return d;
            }
            if (GameState && typeof GameState.get === 'function') {
                const gs = GameState.get('weapons.reloadDuration', null) ?? GameState.get('reloadDuration', null);
                if (typeof gs === 'number' && gs > 0.2) return gs;
            }
            return base;
        }

        _trackGeo(geo) {
            if (geo) this._geometries.push(geo);
            return geo;
        }

        _trackTex(tex) {
            if (tex) this._textures.push(tex);
            return tex;
        }

        _attachOxidationPatch(THREE, parentObj, opts) {
            if (!THREE || !parentObj || !this._materials || !this._materials.oxidePatch) return null;
            const cfg = opts || {};
            const plane = new THREE.Mesh(
                this._trackGeo(new THREE.PlaneGeometry(cfg.w || 0.018, cfg.h || 0.010)),
                this._materials.oxidePatch
            );
            plane.position.set(cfg.x || 0, cfg.y || 0, cfg.z || 0);
            plane.rotation.set(cfg.rx || 0, cfg.ry || 0, cfg.rz || 0);
            plane.renderOrder = 2;
            parentObj.add(plane);
            return plane;
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('17_weapon_pistol_x16.js requires THREE global');
            }

            const opts = options || {};
            this.parentGroup = opts.parentGroup || opts.camera || this._resolveDefaultParent();
            this.textureFactory = opts.textureFactory || TacticalWarfare.PBRTextureFactory || TacticalWarfare.PbrMaterials || null;

            if (!this.parentGroup) {
                return this;
            }

            this.sceneRef = this._resolveScene();
            if (this.sceneRef && this.parentGroup !== this.sceneRef && !this.parentGroup.parent) {
                this.sceneRef.add(this.parentGroup);
            }

            this.clear();
            this._dummyObj = new THREE.Object3D();
            this._tmpVecA = new THREE.Vector3();
            this._tmpVecB = new THREE.Vector3();
            this._tmpQuat = new THREE.Quaternion();

            this._buildMaterials();
            this._buildMeshHierarchy();
            this._buildThumbsForwardHands();
            this._initEffects();
            this._syncAmmoFromState(true);

            this.setVisible(typeof opts.visible === 'boolean' ? opts.visible : false);

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            this.update(0.016, { x: 0, y: 0 });
            return this;
        }

        _buildMaterials() {
            const THREE = global.THREE;

            const slideMaps = createBrushedMetalTextureSet(THREE, {
                seed: 7701,
                baseRgb: [36, 40, 46],
                amp: 11
            });
            const barrelMaps = createBrushedMetalTextureSet(THREE, {
                seed: 7702,
                baseRgb: [158, 164, 174],
                amp: 13
            });
            const frameMaps = createBrushedMetalTextureSet(THREE, {
                seed: 7703,
                baseRgb: [48, 52, 58],
                amp: 10
            });

            this._trackTex(slideMaps.map);
            this._trackTex(slideMaps.roughnessMap);
            this._trackTex(barrelMaps.map);
            this._trackTex(barrelMaps.roughnessMap);
            this._trackTex(frameMaps.map);
            this._trackTex(frameMaps.roughnessMap);

            const oxideTex = this._trackTex(createOxidationPatchTexture(THREE, 7791));
            const reticleTex = this._trackTex(createRedDotReticleTexture(THREE));

            const slideMat = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: slideMaps.map,
                bumpMap: slideMaps.roughnessMap,
                bumpScale: 0.0018,
                roughnessMap: slideMaps.roughnessMap,
                roughness: 0.30,
                metalness: 0.88,
                envMapIntensity: 1.55
            });

            const innerBarrelMat = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: barrelMaps.map,
                bumpMap: barrelMaps.roughnessMap,
                bumpScale: 0.0016,
                roughnessMap: barrelMaps.roughnessMap,
                roughness: 0.22,
                metalness: 0.94,
                envMapIntensity: 1.75
            });

            const frameMat = new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: frameMaps.map,
                bumpMap: frameMaps.roughnessMap,
                bumpScale: 0.0020,
                roughnessMap: frameMaps.roughnessMap,
                roughness: 0.56,
                metalness: 0.35,
                envMapIntensity: 1.3
            });

            const sightHousingMat = new THREE.MeshStandardMaterial({
                color: 0x20242a,
                roughness: 0.34,
                metalness: 0.85,
                envMapIntensity: 1.45
            });

            const sightGlassMat = new THREE.MeshStandardMaterial({
                color: 0x8be9fd,
                transparent: true,
                opacity: 0.24,
                roughness: 0.08,
                metalness: 0.1,
                depthWrite: false,
                side: THREE.DoubleSide
            });

            const reticleMat = new THREE.SpriteMaterial({
                map: reticleTex,
                color: 0xff3b3b,
                transparent: true,
                opacity: 0.96,
                depthWrite: false,
                blending: THREE.AdditiveBlending
            });

            const lightBodyMat = new THREE.MeshStandardMaterial({
                color: 0x262a30,
                roughness: 0.36,
                metalness: 0.82,
                envMapIntensity: 1.4
            });

            const lightLensMat = new THREE.MeshStandardMaterial({
                color: 0xeaf6ff,
                emissive: 0xd8f0ff,
                emissiveIntensity: 2.2,
                roughness: 0.12,
                metalness: 0.1
            });

            const lightBeamMat = new THREE.MeshBasicMaterial({
                color: 0xdff2ff,
                transparent: true,
                opacity: 0.09,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                side: THREE.DoubleSide
            });

            const oxidePatchMat = new THREE.MeshStandardMaterial({
                color: 0xdce2e8,
                map: oxideTex,
                alphaMap: oxideTex,
                transparent: true,
                opacity: 0.45,
                roughness: 0.84,
                metalness: 0.2,
                depthWrite: false,
                polygonOffset: true,
                polygonOffsetFactor: -1
            });

            const gloveOuterMat = new THREE.MeshStandardMaterial({
                color: 0x2d323b,
                roughness: 0.72,
                metalness: 0.14,
                envMapIntensity: 1.15
            });

            const gloveTanMat = new THREE.MeshStandardMaterial({
                color: 0xb49656,
                roughness: 0.68,
                metalness: 0.12,
                envMapIntensity: 1.2
            });

            const brassMat = new THREE.MeshStandardMaterial({
                color: 0xffcf38,
                roughness: 0.18,
                metalness: 0.95
            });

            this.muzzleFlashMat = new THREE.MeshBasicMaterial({
                color: 0xffba52,
                transparent: true,
                opacity: 0.0,
                depthWrite: false,
                blending: THREE.AdditiveBlending
            });

            const sparkMat = new THREE.MeshBasicMaterial({
                color: 0xffd25a,
                transparent: true,
                opacity: 0.95,
                depthWrite: false,
                blending: THREE.AdditiveBlending
            });

            this._materials = {
                slide: slideMat,
                innerBarrel: innerBarrelMat,
                frame: frameMat,
                sightHousing: sightHousingMat,
                sightGlass: sightGlassMat,
                reticle: reticleMat,
                lightBody: lightBodyMat,
                lightLens: lightLensMat,
                lightBeam: lightBeamMat,
                oxidePatch: oxidePatchMat,
                gloveOuter: gloveOuterMat,
                gloveTan: gloveTanMat,
                brass: brassMat,
                flash: this.muzzleFlashMat,
                spark: sparkMat
            };
        }

        _buildMeshHierarchy() {
            const THREE = global.THREE;
            const m = this._materials;

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = 'WeaponPistolX16Root';
            this.rootGroup.scale.set(X16_MODEL_SCALE, X16_MODEL_SCALE, X16_MODEL_SCALE);
            this.rootGroup.position.set(
                X16_SPECS.hipPosition.x,
                X16_SPECS.hipPosition.y,
                X16_SPECS.hipPosition.z
            );
            this.rootGroup.rotation.set(
                X16_SPECS.hipRotation.x,
                X16_SPECS.hipRotation.y,
                X16_SPECS.hipRotation.z
            );
            this.parentGroup.add(this.rootGroup);

            this.weaponBodyGroup = new THREE.Group();
            this.weaponBodyGroup.name = 'X16BodyGroup';
            this.rootGroup.add(this.weaponBodyGroup);

            const frameRailMesh = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.026, 0.018, 0.168)),
                m.frame
            );
            frameRailMesh.position.set(0, -0.002, -0.076);
            this.weaponBodyGroup.add(frameRailMesh);

            this._attachOxidationPatch(THREE, this.weaponBodyGroup, {
                x: 0.0133,
                y: -0.002,
                z: -0.105,
                w: 0.022,
                h: 0.009,
                ry: Math.PI / 2,
                rz: 0.12
            });

            const gripMesh = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.026, 0.088, 0.038)),
                m.frame
            );
            gripMesh.position.set(0, -0.048, 0.004);
            gripMesh.rotation.x = 0.26;
            this.weaponBodyGroup.add(gripMesh);

            const triggerGuardFront = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.012, 0.004, 0.036)),
                m.frame
            );
            triggerGuardFront.position.set(0, -0.026, -0.044);
            this.weaponBodyGroup.add(triggerGuardFront);

            const triggerGuardRear = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.012, 0.018, 0.004)),
                m.frame
            );
            triggerGuardRear.position.set(0, -0.017, -0.026);
            this.weaponBodyGroup.add(triggerGuardRear);

            const triggerShoe = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.005, 0.014, 0.006)),
                m.slide
            );
            triggerShoe.position.set(0, -0.016, -0.038);
            triggerShoe.rotation.x = 0.3;
            this.weaponBodyGroup.add(triggerShoe);

            this.innerBarrelGroup = new THREE.Group();
            this.innerBarrelGroup.name = 'X16InnerBarrelGroup';
            this.innerBarrelGroup.position.set(0, 0.014, -0.082);
            this.weaponBodyGroup.add(this.innerBarrelGroup);

            const barrelGeo = this._trackGeo(new THREE.CylinderGeometry(0.0068, 0.0068, 0.155, 16)).rotateX(Math.PI / 2);
            this.innerBarrelMesh = new THREE.Mesh(barrelGeo, m.innerBarrel);
            this.innerBarrelMesh.position.set(0, 0, -0.012);
            this.innerBarrelGroup.add(this.innerBarrelMesh);

            const chamberHood = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.015, 0.014, 0.036)),
                m.innerBarrel
            );
            chamberHood.position.set(0, 0.002, 0.028);
            this.innerBarrelGroup.add(chamberHood);

            this.slideGroup = new THREE.Group();
            this.slideGroup.name = 'X16SlideGroup';
            this.slideGroup.position.set(0, 0.014, X16_SPECS.slideRestZ);
            this.weaponBodyGroup.add(this.slideGroup);

            const slideGeo = this._trackGeo(new THREE.BoxGeometry(0.025, 0.022, 0.168));
            this.slideMesh = new THREE.Mesh(slideGeo, m.slide);
            this.slideMesh.name = 'X16Slide';
            this.slideGroup.add(this.slideMesh);

            this._attachOxidationPatch(THREE, this.slideGroup, {
                x: 0.0128,
                y: 0.002,
                z: -0.022,
                w: 0.024,
                h: 0.010,
                ry: Math.PI / 2,
                rz: -0.14
            });

            for (let g = 0; g < 5; g++) {
                const serration = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.026, 0.014, 0.0022)),
                    m.innerBarrel
                );
                serration.position.set(0, 0.001, 0.056 + g * 0.0055);
                this.slideGroup.add(serration);
            }

            this.redDotGroup = new THREE.Group();
            this.redDotGroup.name = 'X16ReflexRedDotGroup';
            this.redDotGroup.position.set(0, 0.015, 0.046);
            this.slideGroup.add(this.redDotGroup);

            const sightBase = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.022, 0.004, 0.030)),
                m.sightHousing
            );
            this.redDotGroup.add(sightBase);

            const sightHoodLeft = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.003, 0.016, 0.028)),
                m.sightHousing
            );
            sightHoodLeft.position.set(-0.0095, 0.009, 0);
            this.redDotGroup.add(sightHoodLeft);

            const sightHoodRight = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.003, 0.016, 0.028)),
                m.sightHousing
            );
            sightHoodRight.position.set(0.0095, 0.009, 0);
            this.redDotGroup.add(sightHoodRight);

            const sightGlass = new THREE.Mesh(
                this._trackGeo(new THREE.PlaneGeometry(0.016, 0.013)),
                m.sightGlass
            );
            sightGlass.position.set(0, 0.009, -0.011);
            this.redDotGroup.add(sightGlass);

            if (typeof THREE.Sprite === 'function') {
                this.redDotReticleSprite = new THREE.Sprite(m.reticle);
                this.redDotReticleSprite.position.set(0, 0.009, -0.011);
                this.redDotReticleSprite.scale.set(0.0065, 0.0065, 1);
                this.redDotGroup.add(this.redDotReticleSprite);
            }

            this.weaponLightGroup = new THREE.Group();
            this.weaponLightGroup.name = 'X16TacticalLightGroup';
            this.weaponLightGroup.position.set(0, -0.015, -0.132);
            this.weaponBodyGroup.add(this.weaponLightGroup);

            const lightBody = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.022, 0.016, 0.044)),
                m.lightBody
            );
            this.weaponLightGroup.add(lightBody);

            const bezel = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0085, 0.0085, 0.008, 16)).rotateX(Math.PI / 2),
                m.lightBody
            );
            bezel.position.set(0, -0.001, -0.024);
            this.weaponLightGroup.add(bezel);

            this.weaponLightLensMesh = new THREE.Mesh(
                this._trackGeo(new THREE.CircleGeometry(0.0072, 16)),
                m.lightLens
            );
            this.weaponLightLensMesh.position.set(0, -0.001, -0.0285);
            this.weaponLightLensMesh.rotation.y = Math.PI;
            this.weaponLightGroup.add(this.weaponLightLensMesh);

            const beamGeo = this._trackGeo(new THREE.ConeGeometry(0.11, 0.55, 16, 1, true)).rotateX(-Math.PI / 2);
            this.weaponLightBeamMesh = new THREE.Mesh(beamGeo, m.lightBeam);
            this.weaponLightBeamMesh.position.set(0, -0.001, -0.305);
            this.weaponLightGroup.add(this.weaponLightBeamMesh);

            if (typeof THREE.PointLight === 'function') {
                this.weaponLightPoint = new THREE.PointLight(0xdff2ff, 1.4, 4.5, 1.8);
                this.weaponLightPoint.position.set(0, -0.001, -0.05);
                this.weaponLightGroup.add(this.weaponLightPoint);
            }

            this.magazineGroup = new THREE.Group();
            this.magazineGroup.name = 'X16MagazineGroup';
            this.magazineGroup.position.set(0, -0.086, 0.016);
            this.magazineGroup.rotation.set(0.26, 0, 0);
            this.weaponBodyGroup.add(this.magazineGroup);

            const magBody = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.022, 0.068, 0.032)),
                m.slide
            );
            this.magazineGroup.add(magBody);

            const magBasePlate = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.025, 0.007, 0.036)),
                m.frame
            );
            magBasePlate.position.set(0, -0.036, 0);
            this.magazineGroup.add(magBasePlate);

            this.magazineMesh = this.magazineGroup;

            const roundGeo = this._trackGeo(new THREE.CylinderGeometry(0.0032, 0.0036, 0.024, 8)).rotateZ(Math.PI / 2);
            this.ammoInstancedMesh = new THREE.InstancedMesh(roundGeo, m.brass, MAX_MAG_ROUNDS);
            this.magazineGroup.add(this.ammoInstancedMesh);

            this.muzzleAnchor = new THREE.Object3D();
            this.muzzleAnchor.name = 'X16MuzzleAnchor';
            this.muzzleAnchor.position.set(
                X16_SPECS.muzzleLocalOffset.x,
                X16_SPECS.muzzleLocalOffset.y,
                X16_SPECS.muzzleLocalOffset.z
            );
            this.weaponBodyGroup.add(this.muzzleAnchor);

            const flashGeo = this._trackGeo(new THREE.ConeGeometry(0.028, 0.085, 8)).rotateX(-Math.PI / 2);
            this.muzzleFlashMesh = new THREE.Mesh(flashGeo, this.muzzleFlashMat);
            this.muzzleFlashMesh.position.set(0, 0, -0.035);
            this.muzzleFlashMesh.visible = false;
            this.muzzleAnchor.add(this.muzzleFlashMesh);

            if (typeof THREE.PointLight === 'function') {
                this.muzzleLight = new THREE.PointLight(0xffba52, 0, 4.5, 1.8);
                this.muzzleLight.position.set(0, 0.01, -0.05);
                this.muzzleAnchor.add(this.muzzleLight);
            }
        }

        _buildThumbsForwardHands() {
            const THREE = global.THREE;
            const m = this._materials;

            this.thumbsForwardRigGroup = new THREE.Group();
            this.thumbsForwardRigGroup.name = 'X16ThumbsForwardHandsRig';
            this.weaponBodyGroup.add(this.thumbsForwardRigGroup);

            this.rightHandGroup = new THREE.Group();
            this.rightHandGroup.name = 'X16RightGripHand';
            this.rightHandGroup.position.set(0.018, -0.046, 0.008);
            this.rightHandGroup.rotation.set(0.24, -0.08, -0.14);
            this.thumbsForwardRigGroup.add(this.rightHandGroup);

            const rightPalm = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.020, 0.068, 0.034)),
                m.gloveOuter
            );
            this.rightHandGroup.add(rightPalm);

            const rightKnucklePad = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.016, 0.054, 0.024)),
                m.gloveTan
            );
            rightKnucklePad.position.set(0.006, 0.004, 0.004);
            this.rightHandGroup.add(rightKnucklePad);

            this.rightThumbMesh = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.009, 0.009, 0.042)),
                m.gloveTan
            );
            this.rightThumbMesh.name = 'X16RightThumbForward';
            this.rightThumbMesh.position.set(-0.008, 0.036, -0.022);
            this.rightThumbMesh.rotation.set(0.08, -0.12, 0.15);
            this.rightHandGroup.add(this.rightThumbMesh);

            const fingerGeo = this._trackGeo(new THREE.BoxGeometry(0.018, 0.008, 0.010));

            this.rightIndexFingerMesh = new THREE.Mesh(fingerGeo, m.gloveOuter);
            this.rightIndexFingerMesh.position.set(-0.014, 0.024, -0.016);
            this.rightIndexFingerMesh.rotation.y = 0.25;
            this.rightHandGroup.add(this.rightIndexFingerMesh);

            this.rightMiddleFingerMesh = new THREE.Mesh(fingerGeo, m.gloveOuter);
            this.rightMiddleFingerMesh.position.set(-0.015, 0.012, -0.012);
            this.rightMiddleFingerMesh.rotation.y = 0.2;
            this.rightHandGroup.add(this.rightMiddleFingerMesh);

            this.rightRingFingerMesh = new THREE.Mesh(fingerGeo, m.gloveOuter);
            this.rightRingFingerMesh.position.set(-0.015, 0.000, -0.010);
            this.rightRingFingerMesh.rotation.y = 0.2;
            this.rightHandGroup.add(this.rightRingFingerMesh);

            this.rightPinkyFingerMesh = new THREE.Mesh(fingerGeo, m.gloveOuter);
            this.rightPinkyFingerMesh.position.set(-0.014, -0.012, -0.008);
            this.rightPinkyFingerMesh.rotation.y = 0.2;
            this.rightHandGroup.add(this.rightPinkyFingerMesh);

            this.leftHandGroup = new THREE.Group();
            this.leftHandGroup.name = 'X16LeftSupportHandThumbsForward';
            this.leftHandGroup.position.set(-0.022, -0.048, -0.004);
            this.leftHandGroup.rotation.set(0.22, 0.24, 0.34);
            this.thumbsForwardRigGroup.add(this.leftHandGroup);

            const leftPalm = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.018, 0.064, 0.036)),
                m.gloveOuter
            );
            this.leftHandGroup.add(leftPalm);

            const leftBackPad = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.014, 0.052, 0.026)),
                m.gloveTan
            );
            leftBackPad.position.set(-0.007, 0.004, 0.002);
            this.leftHandGroup.add(leftBackPad);

            this.leftThumbMesh = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.009, 0.009, 0.056)),
                m.gloveTan
            );
            this.leftThumbMesh.name = 'X16LeftThumbForward';
            this.leftThumbMesh.position.set(0.016, 0.042, -0.036);
            this.leftThumbMesh.rotation.set(0.04, 0.08, -0.12);
            this.leftHandGroup.add(this.leftThumbMesh);

            this.leftIndexFingerMesh = new THREE.Mesh(fingerGeo, m.gloveOuter);
            this.leftIndexFingerMesh.position.set(0.014, 0.022, -0.006);
            this.leftIndexFingerMesh.rotation.y = -0.25;
            this.leftHandGroup.add(this.leftIndexFingerMesh);

            this.leftMiddleFingerMesh = new THREE.Mesh(fingerGeo, m.gloveOuter);
            this.leftMiddleFingerMesh.position.set(0.015, 0.010, -0.004);
            this.leftMiddleFingerMesh.rotation.y = -0.2;
            this.leftHandGroup.add(this.leftMiddleFingerMesh);

            this.leftRingFingerMesh = new THREE.Mesh(fingerGeo, m.gloveOuter);
            this.leftRingFingerMesh.position.set(0.015, -0.002, -0.002);
            this.leftRingFingerMesh.rotation.y = -0.2;
            this.leftHandGroup.add(this.leftRingFingerMesh);

            this.leftPinkyFingerMesh = new THREE.Mesh(fingerGeo, m.gloveOuter);
            this.leftPinkyFingerMesh.position.set(0.014, -0.014, 0.0);
            this.leftPinkyFingerMesh.rotation.y = -0.2;
            this.leftHandGroup.add(this.leftPinkyFingerMesh);
        }

        _initEffects() {
            const THREE = global.THREE;
            const m = this._materials;
            const worldParent = this.sceneRef || this.parentGroup;
            if (!THREE || !m || !worldParent) return;

            const sparkGeo = this._trackGeo(new THREE.BoxGeometry(0.003, 0.003, 0.020));
            this.sparksInstancedMesh = new THREE.InstancedMesh(sparkGeo, m.spark, MAX_SPARK_PARTICLES);
            this.sparksInstancedMesh.frustumCulled = false;
            worldParent.add(this.sparksInstancedMesh);

            this._sparks = [];
            for (let i = 0; i < MAX_SPARK_PARTICLES; i++) {
                this._sparks.push({ active: false, age: 0, life: 0.10, pos: new THREE.Vector3(0, -50, 0), vel: new THREE.Vector3() });
                this._dummyObj.position.set(0, -50, 0);
                this._dummyObj.scale.set(0.0001, 0.0001, 0.0001);
                this._dummyObj.updateMatrix();
                this.sparksInstancedMesh.setMatrixAt(i, this._dummyObj.matrix);
            }
            this.sparksInstancedMesh.instanceMatrix.needsUpdate = true;

            const shellGeo = this._trackGeo(new THREE.CylinderGeometry(0.0034, 0.0038, 0.019, 8)).rotateZ(Math.PI / 2);
            this.shellsInstancedMesh = new THREE.InstancedMesh(shellGeo, m.brass, MAX_SHELL_CASINGS);
            this.shellsInstancedMesh.frustumCulled = false;
            worldParent.add(this.shellsInstancedMesh);

            this._shells = [];
            for (let s = 0; s < MAX_SHELL_CASINGS; s++) {
                this._shells.push({
                    active: false,
                    age: 0,
                    life: 1.1,
                    bounced: false,
                    pos: new THREE.Vector3(0, -50, 0),
                    vel: new THREE.Vector3(),
                    rot: new THREE.Euler(),
                    angVel: new THREE.Vector3()
                });
                this._dummyObj.position.set(0, -50, 0);
                this._dummyObj.scale.set(0.0001, 0.0001, 0.0001);
                this._dummyObj.updateMatrix();
                this.shellsInstancedMesh.setMatrixAt(s, this._dummyObj.matrix);
            }
            this.shellsInstancedMesh.instanceMatrix.needsUpdate = true;
        }

        _spawnMuzzleEffects() {
            const THREE = global.THREE;
            if (!THREE || !this.muzzleAnchor) return;
            this.rootGroup.updateMatrixWorld(true);

            this.muzzleAnchor.getWorldPosition(this._tmpVecA);
            const spParent = this.sparksInstancedMesh && this.sparksInstancedMesh.parent;
            if (spParent && spParent !== this.sceneRef) spParent.worldToLocal(this._tmpVecA);

            let spawned = 0;
            for (let i = 0; i < this._sparks.length && spawned < 6; i++) {
                const sp = this._sparks[i];
                if (!sp.active) {
                    sp.active = true;
                    sp.age = 0;
                    sp.life = 0.07 + Math.random() * 0.05;
                    sp.pos.copy(this._tmpVecA);
                    this._tmpVecB.set((Math.random() - 0.5) * 3.5, (Math.random() - 0.2) * 3.2, -2.5 - Math.random() * 2.0);
                    this.rootGroup.getWorldQuaternion(this._tmpQuat);
                    this._tmpVecB.applyQuaternion(this._tmpQuat);
                    sp.vel.copy(this._tmpVecB);
                    spawned++;
                }
            }
        }

        _spawnSpentShell() {
            const THREE = global.THREE;
            if (!THREE || !this.weaponBodyGroup || !this._shells.length) return;
            this.rootGroup.updateMatrixWorld(true);

            let freeShell = null;
            for (let i = 0; i < this._shells.length; i++) {
                if (!this._shells[i].active) {
                    freeShell = this._shells[i];
                    break;
                }
            }
            if (!freeShell) freeShell = this._shells[0];

            this._tmpVecA.set(
                X16_SPECS.ejectionPortOffset.x,
                X16_SPECS.ejectionPortOffset.y,
                X16_SPECS.ejectionPortOffset.z
            );
            this.weaponBodyGroup.localToWorld(this._tmpVecA);
            const shParent = this.shellsInstancedMesh && this.shellsInstancedMesh.parent;
            if (shParent && shParent !== this.sceneRef) shParent.worldToLocal(this._tmpVecA);

            freeShell.active = true;
            freeShell.age = 0;
            freeShell.life = 1.1;
            freeShell.bounced = false;
            freeShell.pos.copy(this._tmpVecA);

            this._tmpVecB.set(2.4 + Math.random() * 1.1, 1.9 + Math.random() * 0.8, 0.6 + Math.random() * 0.5);
            this.rootGroup.getWorldQuaternion(this._tmpQuat);
            this._tmpVecB.applyQuaternion(this._tmpQuat);
            freeShell.vel.copy(this._tmpVecB);
            freeShell.rot.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
            freeShell.angVel.set(24 + Math.random() * 14, 28 + Math.random() * 14, 22 + Math.random() * 12);
        }

        _updateEffects(dt) {
            const THREE = global.THREE;
            if (!THREE || !this._dummyObj) return;

            if (this.sparksInstancedMesh && this._sparks.length) {
                let changed = false;
                for (let i = 0; i < this._sparks.length; i++) {
                    const sp = this._sparks[i];
                    if (!sp.active) continue;
                    changed = true;
                    sp.age += dt;
                    if (sp.age >= sp.life) {
                        sp.active = false;
                        this._dummyObj.position.set(0, -50, 0);
                        this._dummyObj.scale.set(0.0001, 0.0001, 0.0001);
                        this._dummyObj.updateMatrix();
                        this.sparksInstancedMesh.setMatrixAt(i, this._dummyObj.matrix);
                        continue;
                    }
                    sp.pos.addScaledVector(sp.vel, dt);
                    sp.vel.multiplyScalar(Math.exp(-9 * dt));
                    const r = 1 - sp.age / sp.life;
                    this._dummyObj.position.copy(sp.pos);
                    this._dummyObj.lookAt(sp.pos.x + sp.vel.x, sp.pos.y + sp.vel.y, sp.pos.z + sp.vel.z);
                    this._dummyObj.scale.set(r, r, Math.max(0.25, r * 1.2));
                    this._dummyObj.updateMatrix();
                    this.sparksInstancedMesh.setMatrixAt(i, this._dummyObj.matrix);
                }
                if (changed) this.sparksInstancedMesh.instanceMatrix.needsUpdate = true;
            }

            if (this.shellsInstancedMesh && this._shells.length) {
                let changed = false;
                const floorY = -2.4;
                for (let s = 0; s < this._shells.length; s++) {
                    const sh = this._shells[s];
                    if (!sh.active) continue;
                    changed = true;
                    sh.age += dt;
                    if (sh.age >= sh.life) {
                        sh.active = false;
                        this._dummyObj.position.set(0, -50, 0);
                        this._dummyObj.scale.set(0.0001, 0.0001, 0.0001);
                        this._dummyObj.updateMatrix();
                        this.shellsInstancedMesh.setMatrixAt(s, this._dummyObj.matrix);
                        continue;
                    }
                    sh.vel.y -= 15.0 * dt;
                    sh.pos.addScaledVector(sh.vel, dt);
                    if (sh.pos.y < floorY) {
                        sh.pos.y = floorY;
                        if (!sh.bounced) {
                            sh.bounced = true;
                            sh.vel.y = Math.abs(sh.vel.y) * 0.35;
                            sh.vel.x *= 0.65;
                            sh.vel.z *= 0.65;
                            sh.angVel.multiplyScalar(0.5);
                        } else {
                            sh.vel.x *= 0.8;
                            sh.vel.z *= 0.8;
                            sh.vel.y = 0;
                        }
                    }
                    sh.rot.x += sh.angVel.x * dt;
                    sh.rot.y += sh.angVel.y * dt;
                    sh.rot.z += sh.angVel.z * dt;
                    const fade = sh.age > sh.life - 0.2 ? Math.max(0.01, (sh.life - sh.age) / 0.2) : 1;
                    this._dummyObj.position.copy(sh.pos);
                    this._dummyObj.rotation.copy(sh.rot);
                    this._dummyObj.scale.set(fade * X16_MODEL_SCALE, fade * X16_MODEL_SCALE, fade * X16_MODEL_SCALE);
                    this._dummyObj.updateMatrix();
                    this.shellsInstancedMesh.setMatrixAt(s, this._dummyObj.matrix);
                }
                if (changed) this.shellsInstancedMesh.instanceMatrix.needsUpdate = true;
            }
        }

        _syncAmmoFromState(forceRefresh) {
            let nextCount = this._ammoCount;
            if (this._isReloading) {
                nextCount = MAX_MAG_ROUNDS;
            } else if (GameState && typeof GameState.get === 'function') {
                const raw = GameState.get('weapons.pistolAmmo', null)
                    ?? GameState.get('weapons.x16Ammo', null)
                    ?? GameState.get('weapons.magAmmo', null)
                    ?? GameState.get('weapons.ammoInMag', null)
                    ?? GameState.get('weapons.currentAmmo', null)
                    ?? GameState.get('ammo.current', null)
                    ?? GameState.get('ammo', null);
                if (typeof raw === 'number' && !Number.isNaN(raw)) {
                    nextCount = Math.round(clamp(raw, 0, MAX_MAG_ROUNDS));
                }
            }
            this._slideLockedBack = Boolean(nextCount <= 0 && !this._isReloading);
            if (!forceRefresh && nextCount === this._lastRenderedAmmoCount) return;
            this._ammoCount = nextCount;
            this._lastRenderedAmmoCount = nextCount;
            this._rebuildAmmoInstances(nextCount);
        }

        _rebuildAmmoInstances(count) {
            const THREE = global.THREE;
            if (!THREE || !this.ammoInstancedMesh) return;
            if (!this._dummyObj) this._dummyObj = new THREE.Object3D();

            const n = Math.round(clamp(count, 0, MAX_MAG_ROUNDS));
            for (let i = 0; i < MAX_MAG_ROUNDS; i++) {
                if (i < n) {
                    const yOff = -0.026 + (i / Math.max(1, MAX_MAG_ROUNDS - 1)) * 0.046;
                    this._dummyObj.position.set(0, yOff, 0);
                    this._dummyObj.rotation.set(0, 0, 0);
                    this._dummyObj.scale.set(1, 1, 1);
                } else {
                    this._dummyObj.position.set(0, -10, 0);
                    this._dummyObj.scale.set(0.0001, 0.0001, 0.0001);
                }
                this._dummyObj.updateMatrix();
                this.ammoInstancedMesh.setMatrixAt(i, this._dummyObj.matrix);
            }
            this.ammoInstancedMesh.instanceMatrix.needsUpdate = true;
        }

        _checkWarzoneFastDraw() {
            if (!GameState || typeof GameState.get !== 'function') return;
            const activeId = GameState.get('weapons.activeId', null) ?? GameState.get('activeWeaponId', null);
            const primaryAmmo = GameState.get('weapons.primaryAmmo', null)
                ?? GameState.get('weapons.mainAmmo', null)
                ?? GameState.get('weapons.rifleAmmo', null)
                ?? GameState.get('primaryAmmo', null);

            if (typeof primaryAmmo === 'number' && !Number.isNaN(primaryAmmo)) {
                const prev = this._lastPrimaryAmmo;
                this._lastPrimaryAmmo = primaryAmmo;
                if (typeof prev === 'number' && prev > 0 && primaryAmmo <= 0 && activeId !== X16_SPECS.id) {
                    this._quickSwitchedFromEmptyPrimary = true;
                    if (GameState && typeof GameState.patch === 'function') {
                        GameState.patch('weapons', {
                            activeId: X16_SPECS.id,
                            fastDraw: true,
                            quickSwitch: true
                        }, true);
                    }
                    if (EventBus && Events.WEAPON_EQUIP) {
                        EventBus.emit(Events.WEAPON_EQUIP, {
                            weaponId: X16_SPECS.id,
                            id: X16_SPECS.id,
                            fastDraw: true,
                            reason: 'primary_empty'
                        });
                    }
                    this.triggerFastDraw();
                }
            }
        }

        triggerFastDraw() {
            this._fastDrawTimer = this._fastDrawDuration;
            this._isReloading = false;
            this._reloadProgress = 0;
            this.setVisible(true);
            if (this.rootGroup) {
                this.rootGroup.position.set(
                    X16_SPECS.hipPosition.x + 0.08,
                    X16_SPECS.hipPosition.y - 0.14,
                    X16_SPECS.hipPosition.z + 0.06
                );
                this.rootGroup.rotation.set(0.32, -0.24, 0.28);
            }
        }

        _bindEvents() {
            if (!EventBus || !Events) return;

            const fireEvts = [Events.WEAPON_FIRE, Events.WEAPON_FIRED, 'weapon:fired'].filter(Boolean);
            for (let i = 0; i < fireEvts.length; i++) {
                this._unsubscribers.push(
                    EventBus.on(fireEvts[i], (payload) => {
                        if (!this._isVisible) return;
                        if (payload && payload.weaponId && payload.weaponId !== X16_SPECS.id) return;
                        this.triggerFireKick();
                    })
                );
            }

            const equipEvts = [Events.WEAPON_EQUIP, Events.WEAPON_SWITCHED, 'weapon:switched'].filter(Boolean);
            for (let i = 0; i < equipEvts.length; i++) {
                this._unsubscribers.push(
                    EventBus.on(equipEvts[i], (payload) => {
                        const wId = payload && (payload.weaponId || payload.weaponKey || payload.id);
                        if (wId) {
                            const isSelf = String(wId).toUpperCase().indexOf('X16') !== -1 || wId === X16_SPECS.id;
                            const wasVisible = this._isVisible;
                            this.setVisible(isSelf);
                            if (isSelf && !wasVisible) {
                                const fast = Boolean((payload && payload.fastDraw) || this._quickSwitchedFromEmptyPrimary);
                                if (fast) {
                                    this.triggerFastDraw();
                                    this._quickSwitchedFromEmptyPrimary = false;
                                }
                            }
                            this._syncAmmoFromState(true);
                        }
                    })
                );
            }

            const reloadStartEvts = [Events.WEAPON_RELOAD_START, Events.RELOAD_START, Events.RELOAD_STARTED].filter(Boolean);
            for (let i = 0; i < reloadStartEvts.length; i++) {
                this._unsubscribers.push(
                    EventBus.on(reloadStartEvts[i], (payload) => {
                        if (!this._isVisible) return;
                        if (payload && payload.weaponId && payload.weaponId !== X16_SPECS.id) return;
                        this._isReloading = true;
                        this._reloadProgress = 0;
                        this._reloadClock = 0;
                        this._slideLockedBack = false;
                        this._reloadDuration = this._resolveReloadDuration(payload && payload.duration);
                        this._syncAmmoFromState(true);
                    })
                );
            }

            if (Events.WEAPON_RELOAD_PROGRESS) {
                this._unsubscribers.push(
                    EventBus.on(Events.WEAPON_RELOAD_PROGRESS, (payload) => {
                        if (!this._isVisible || !payload) return;
                        this._isReloading = true;
                        this._reloadProgress = clamp(payload.progress || 0, 0, 1);
                    })
                );
            }

            const reloadEndEvts = [
                Events.WEAPON_RELOAD_FINISH,
                Events.WEAPON_RELOAD_CANCEL,
                Events.RELOAD_FINISH,
                Events.RELOAD_COMPLETE
            ].filter(Boolean);
            for (let i = 0; i < reloadEndEvts.length; i++) {
                this._unsubscribers.push(
                    EventBus.on(reloadEndEvts[i], () => {
                        this._isReloading = false;
                        this._reloadProgress = 0;
                        this._reloadClock = 0;
                        this._syncAmmoFromState(true);
                    })
                );
            }

            const lightEvts = ['weapon:toggle_light', 'input:action'].filter(Boolean);
            for (let i = 0; i < lightEvts.length; i++) {
                this._unsubscribers.push(
                    EventBus.on(lightEvts[i], (payload) => {
                        if (!this._isVisible) return;
                        if (lightEvts[i] === 'input:action' && (!payload || payload.action !== 'flashlight' || !payload.value)) return;
                        this._weaponLightOn = !this._weaponLightOn;
                        this._applyLightState();
                    })
                );
            }
        }

        _applyLightState() {
            const on = Boolean(this._weaponLightOn && this._isVisible);
            if (this.weaponLightLensMesh && this._materials) {
                this._materials.lightLens.emissiveIntensity = on ? 2.2 : 0.0;
            }
            if (this.weaponLightBeamMesh) {
                this.weaponLightBeamMesh.visible = on;
            }
            if (this.weaponLightPoint) {
                this.weaponLightPoint.intensity = on ? 1.4 : 0.0;
            }
        }

        triggerFireKick() {
            this._recoilPosZ = clamp(this._recoilPosZ + X16_SPECS.recoilKickZ, 0, 0.08);
            this._recoilPosY = clamp(this._recoilPosY + X16_SPECS.recoilKickY, -0.02, 0.045);
            this._recoilRotX = clamp(this._recoilRotX + X16_SPECS.recoilPitch, -0.05, 0.22);
            this._recoilRotY = clamp(this._recoilRotY + (Math.random() - 0.5) * 2 * X16_SPECS.recoilYaw, -0.08, 0.08);
            this._recoilRotZ = clamp(this._recoilRotZ + (Math.random() - 0.5) * 2 * X16_SPECS.recoilRoll, -0.14, 0.14);

            this._blowbackAmount = 1.0;

            if (!this._isReloading) {
                this._ammoCount = Math.max(0, this._ammoCount - 1);
                this._lastRenderedAmmoCount = this._ammoCount;
                this._rebuildAmmoInstances(this._ammoCount);
                this._slideLockedBack = Boolean(this._ammoCount <= 0);
            }

            this._spawnSpentShell();
            this._spawnMuzzleEffects();

            this._flashTimer = 0.036;
            if (this.muzzleFlashMesh && this.muzzleFlashMat) {
                this.muzzleFlashMesh.visible = true;
                this.muzzleFlashMesh.rotation.z = Math.random() * Math.PI * 2;
                const s = 0.78 + Math.random() * 0.35;
                this.muzzleFlashMesh.scale.set(s, s, s);
                this.muzzleFlashMat.opacity = 0.88;
            }
            if (this.muzzleLight) {
                this.muzzleLight.intensity = 4.2;
            }
        }

        setVisible(visible) {
            this._isVisible = Boolean(visible);
            if (this.rootGroup) {
                this.rootGroup.visible = this._isVisible;
            }
            this._applyLightState();
            if (!this._isVisible) {
                this._isReloading = false;
                this._reloadProgress = 0;
                this._reloadClock = 0;
                this._fastDrawTimer = 0;
                this._blowbackAmount = 0;
                this._flashTimer = 0;
                if (this.muzzleFlashMesh && this.muzzleFlashMat) {
                    this.muzzleFlashMesh.visible = false;
                    this.muzzleFlashMat.opacity = 0;
                }
                if (this.muzzleLight) {
                    this.muzzleLight.intensity = 0;
                }
            } else {
                this._syncAmmoFromState(true);
            }
        }

        isVisible() {
            return this._isVisible;
        }

        setAiming(aiming) {
            this._isAiming = Boolean(aiming);
        }

        setSprinting(sprinting) {
            this._isSprinting = Boolean(sprinting);
        }

        setReloading(reloading) {
            const next = Boolean(reloading);
            if (next && !this._isReloading) {
                this._isReloading = true;
                this._reloadProgress = 0;
                this._reloadClock = 0;
                this._slideLockedBack = false;
                this._reloadDuration = this._resolveReloadDuration(this._reloadDuration);
                this._syncAmmoFromState(true);
            } else if (!next && this._isReloading) {
                this._isReloading = false;
                this._reloadProgress = 0;
                this._reloadClock = 0;
                this._syncAmmoFromState(true);
            }
        }

        getMuzzleWorldPosition(targetVector) {
            const THREE = global.THREE;
            const out = targetVector || new THREE.Vector3();
            if (this.muzzleAnchor && this.rootGroup) {
                this.rootGroup.updateMatrixWorld(true);
                this.muzzleAnchor.getWorldPosition(out);
            }
            return out;
        }

        _computeSway(dt, bobX, bobY) {
            let speedRatio = 0;
            if (GameState && typeof GameState.get === 'function') {
                const gsSpeed = GameState.get('player.speedRatio', null) ?? GameState.get('speedRatio', null);
                const gsMoving = Boolean(GameState.get('player.isMoving', false) || GameState.get('isMoving', false));
                if (typeof gsSpeed === 'number' && !Number.isNaN(gsSpeed)) {
                    speedRatio = clamp(gsSpeed, 0, 1.5);
                } else if (gsMoving) {
                    speedRatio = this._isSprinting ? 1.15 : 0.72;
                }
            }
            const bobMag = Math.hypot(bobX, bobY);
            if (speedRatio <= 0.01 && bobMag > 0.00015) {
                speedRatio = clamp(bobMag * 28.0, 0.15, 1.15);
            }

            const moveWeight = smoothstep(0.05, 0.45, speedRatio);
            const sprintActive = Boolean(this._isSprinting && speedRatio > 0.12 && !this._isReloading && !this._isAiming);
            this._swayClock += dt * (sprintActive ? 1.15 : 0.95) * Math.PI * 2;

            const spear = moveWeight > 0.01 ? spearCycleWave(this._swayClock) : 0;
            const wave = Math.sin(this._swayClock) * 0.75 + Math.cos(this._swayClock * 0.5 + bobX * 16.0) * 0.25;
            const aimFactor = this._isAiming ? 0.15 : 1.0;
            const scale = moveWeight * aimFactor * (this._isReloading ? 0.25 : 1.0);
            const thrust = sprintActive ? spear : 0;

            const targetX = (wave * 0.0035 + thrust * 0.012) * scale;
            const targetY = (-thrust * 0.010) * scale;
            const targetZ = (thrust * 0.016) * scale;
            const targetRotX = (-thrust * 0.05) * scale;
            const targetRotY = (thrust * 0.065) * scale;
            const targetRotZ = (-wave * 0.012 - thrust * 0.04) * scale;

            const alpha = 1 - Math.exp(-14 * dt);
            this._smoothSwayX = lerp(this._smoothSwayX, targetX, alpha);
            this._smoothSwayY = lerp(this._smoothSwayY, targetY, alpha);
            this._smoothSwayZ = lerp(this._smoothSwayZ, targetZ, alpha);
            this._smoothSwayRotX = lerp(this._smoothSwayRotX, targetRotX, alpha);
            this._smoothSwayRotY = lerp(this._smoothSwayRotY, targetRotY, alpha);
            this._smoothSwayRotZ = lerp(this._smoothSwayRotZ, targetRotZ, alpha);

            return {
                posX: this._smoothSwayX,
                posY: this._smoothSwayY,
                posZ: this._smoothSwayZ,
                rotX: this._smoothSwayRotX,
                rotY: this._smoothSwayRotY,
                rotZ: this._smoothSwayRotZ
            };
        }

        update(deltaTime, bobOffset) {
            if (!this.rootGroup && global.THREE) {
                this.init({ visible: this._isVisible });
            }
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);

            this._checkWarzoneFastDraw();

            if (!this._isVisible || !this.rootGroup) {
                this._updateEffects(dt);
                return;
            }

            this.rootGroup.visible = true;
            this._syncAmmoFromState(false);

            let snapAlpha = 1 - Math.exp(-22 * dt);
            if (this._fastDrawTimer > 0) {
                this._fastDrawTimer = Math.max(0, this._fastDrawTimer - dt);
                snapAlpha = 1 - Math.exp(-38 * dt);
            }

            let swayX = 0;
            let swayY = 0;
            let swayZ = 0;
            let swayRotX = 0;
            let swayRotY = 0;
            let swayRotZ = 0;

            if (this._isReloading) {
                this._reloadClock += dt;
                const inspectMod = TacticalWarfare.FpReloadInspect;
                const extProg = inspectMod && typeof inspectMod.progress === 'number'
                    ? clamp(inspectMod.progress, 0, 1)
                    : (GameState && typeof GameState.get === 'function' ? GameState.get('weapons.reloadProgress', null) : null);

                if (typeof extProg === 'number' && !Number.isNaN(extProg)) {
                    this._reloadProgress = clamp(extProg, 0, 1);
                } else {
                    this._reloadProgress = Math.min(1, this._reloadProgress + dt / Math.max(0.2, this._reloadDuration));
                }

                const arc = Math.sin(clamp(this._reloadProgress, 0, 1) * Math.PI);
                swayX = -0.016 * arc;
                swayY = 0.010 * arc;
                swayRotX = 0.22 * arc;
                swayRotY = -0.14 * arc;
                swayRotZ = 0.12 * arc;

                if (this._reloadProgress >= 1) {
                    this._isReloading = false;
                    this._reloadProgress = 0;
                    this._reloadClock = 0;
                    this._ammoCount = MAX_MAG_ROUNDS;
                    this._lastRenderedAmmoCount = MAX_MAG_ROUNDS;
                    this._rebuildAmmoInstances(MAX_MAG_ROUNDS);
                    this._slideLockedBack = false;
                }
            }

            let targetPos = X16_SPECS.hipPosition;
            let targetRot = X16_SPECS.hipRotation;

            if (this._isSprinting && !this._isAiming && !this._isReloading) {
                targetPos = X16_SPECS.sprintPosition;
                targetRot = X16_SPECS.sprintRotation;
            } else if (this._isAiming && !this._isReloading) {
                targetPos = X16_SPECS.adsPosition;
                targetRot = X16_SPECS.adsRotation;
            }

            const bobX = bobOffset && typeof bobOffset.x === 'number' ? bobOffset.x : 0;
            const bobY = bobOffset && typeof bobOffset.y === 'number' ? bobOffset.y : 0;
            const moveSway = this._computeSway(dt, bobX, bobY);

            this.rootGroup.position.x = lerp(this.rootGroup.position.x, targetPos.x + swayX + moveSway.posX, snapAlpha);
            this.rootGroup.position.y = lerp(this.rootGroup.position.y, targetPos.y + swayY + moveSway.posY, snapAlpha);
            this.rootGroup.position.z = lerp(this.rootGroup.position.z, targetPos.z + swayZ + moveSway.posZ, snapAlpha);

            this.rootGroup.rotation.x = lerp(this.rootGroup.rotation.x, targetRot.x + swayRotX + moveSway.rotX, snapAlpha);
            this.rootGroup.rotation.y = lerp(this.rootGroup.rotation.y, targetRot.y + swayRotY + moveSway.rotY, snapAlpha);
            this.rootGroup.rotation.z = lerp(this.rootGroup.rotation.z, targetRot.z + swayRotZ + moveSway.rotZ, snapAlpha);

            const recoilDecay = Math.exp(-24 * dt);
            this._recoilPosZ *= recoilDecay;
            this._recoilPosY *= recoilDecay;
            this._recoilRotX *= recoilDecay;
            this._recoilRotY *= recoilDecay;
            this._recoilRotZ *= recoilDecay;

            this._blowbackAmount = Math.max(0, this._blowbackAmount - dt * 14.0);

            if (this.weaponBodyGroup) {
                this.weaponBodyGroup.position.set(0, this._recoilPosY, this._recoilPosZ);
                this.weaponBodyGroup.rotation.set(this._recoilRotX, this._recoilRotY, this._recoilRotZ);
            }

            if (this.slideGroup) {
                const blowbackTravel = (X16_SPECS.slideBlowbackZ - X16_SPECS.slideRestZ) * this._blowbackAmount;
                const lockTravel = this._slideLockedBack ? (X16_SPECS.slideLockZ - X16_SPECS.slideRestZ) : 0;
                const travelZ = Math.max(blowbackTravel, lockTravel);
                this.slideGroup.position.z = X16_SPECS.slideRestZ + travelZ;
            }

            if (this.magazineGroup) {
                let magDropY = 0;
                let magDropZ = 0;
                if (this._isReloading) {
                    const p = this._reloadProgress;
                    if (p < 0.42) {
                        const k = p / 0.42;
                        magDropY = -k * 0.095;
                        magDropZ = k * 0.028;
                    } else if (p < 0.54) {
                        magDropY = -0.095;
                        magDropZ = 0.028;
                    } else if (p < 0.85) {
                        const k = 1 - (p - 0.54) / 0.31;
                        magDropY = -k * 0.095;
                        magDropZ = k * 0.028;
                    }
                }
                this.magazineGroup.position.y = -0.086 + magDropY;
                this.magazineGroup.position.z = 0.016 + magDropZ;
            }

            if (this.thumbsForwardRigGroup) {
                let leftSupportOffsetX = 0;
                let leftSupportOffsetY = 0;
                let leftSupportOffsetZ = 0;
                if (this._isReloading) {
                    const p = this._reloadProgress;
                    const arc = Math.sin(clamp(p, 0, 1) * Math.PI);
                    leftSupportOffsetX = -0.045 * arc;
                    leftSupportOffsetY = -0.040 * arc;
                    leftSupportOffsetZ = 0.025 * arc;
                }
                if (this.leftHandGroup) {
                    this.leftHandGroup.position.set(
                        -0.022 + leftSupportOffsetX,
                        -0.048 + leftSupportOffsetY,
                        -0.004 + leftSupportOffsetZ
                    );
                }
            }

            if (this._flashTimer > 0) {
                this._flashTimer = Math.max(0, this._flashTimer - dt);
                const ratio = clamp(this._flashTimer / 0.036, 0, 1);
                if (this.muzzleFlashMat) this.muzzleFlashMat.opacity = 0.88 * ratio;
                if (this.muzzleLight) this.muzzleLight.intensity = 4.2 * ratio;
                if (this._flashTimer <= 0) {
                    if (this.muzzleFlashMesh) this.muzzleFlashMesh.visible = false;
                    if (this.muzzleLight) this.muzzleLight.intensity = 0;
                }
            }

            this.rootGroup.updateMatrixWorld(true);
            this._updateEffects(dt);
        }

        clear() {
            if (this.rootGroup && this.rootGroup.parent) {
                this.rootGroup.parent.remove(this.rootGroup);
            }
            if (this.sparksInstancedMesh && this.sparksInstancedMesh.parent) {
                this.sparksInstancedMesh.parent.remove(this.sparksInstancedMesh);
            }
            if (this.shellsInstancedMesh && this.shellsInstancedMesh.parent) {
                this.shellsInstancedMesh.parent.remove(this.shellsInstancedMesh);
            }

            this.rootGroup = null;
            this.weaponBodyGroup = null;
            this.slideGroup = null;
            this.slideMesh = null;
            this.innerBarrelGroup = null;
            this.innerBarrelMesh = null;
            this.redDotGroup = null;
            this.redDotReticleSprite = null;
            this.weaponLightGroup = null;
            this.weaponLightLensMesh = null;
            this.weaponLightBeamMesh = null;
            this.weaponLightPoint = null;
            this.magazineGroup = null;
            this.magazineMesh = null;
            this.ammoInstancedMesh = null;
            this.thumbsForwardRigGroup = null;
            this.rightHandGroup = null;
            this.rightThumbMesh = null;
            this.rightIndexFingerMesh = null;
            this.rightMiddleFingerMesh = null;
            this.rightRingFingerMesh = null;
            this.rightPinkyFingerMesh = null;
            this.leftHandGroup = null;
            this.leftThumbMesh = null;
            this.leftIndexFingerMesh = null;
            this.leftMiddleFingerMesh = null;
            this.leftRingFingerMesh = null;
            this.leftPinkyFingerMesh = null;
            this.muzzleAnchor = null;
            this.muzzleFlashMesh = null;
            this.muzzleFlashMat = null;
            this.muzzleLight = null;
            this.sparksInstancedMesh = null;
            this.shellsInstancedMesh = null;
            this._sparks = [];
            this._shells = [];

            for (let i = 0; i < this._geometries.length; i++) {
                const g = this._geometries[i];
                if (g && typeof g.dispose === 'function') g.dispose();
            }
            this._geometries = [];

            for (let i = 0; i < this._textures.length; i++) {
                const t = this._textures[i];
                if (t && typeof t.dispose === 'function') t.dispose();
            }
            this._textures = [];

            if (this._materials) {
                const keys = Object.keys(this._materials);
                for (let i = 0; i < keys.length; i++) {
                    const mat = this._materials[keys[i]];
                    if (mat && typeof mat.dispose === 'function') mat.dispose();
                }
                this._materials = null;
            }
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i++) {
                if (typeof this._unsubscribers[i] === 'function') this._unsubscribers[i]();
            }
            this._unsubscribers = [];
            this.clear();
            this.initialized = false;
        }
    }

    const weaponPistolX16Instance = new WeaponPistolX16();

    const moduleExport = {
        WeaponPistolX16Class: WeaponPistolX16,
        instance: weaponPistolX16Instance,
        X16_SPECS: X16_SPECS
    };

    TacticalWarfare.WeaponPistolX16 = weaponPistolX16Instance;
    TacticalWarfare.registerModule('17_weapon_pistol_x16', moduleExport);
})(window);
