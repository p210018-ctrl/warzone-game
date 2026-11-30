(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare = global.TacticalWarfare || {};
    const EventBus = TacticalWarfare.EventBus || global.EventBus || null;
    const Events = TacticalWarfare.Events || {};
    const GameState = TacticalWarfare.GameState || global.GameState || null;

    const WEAPON_KEYS_BY_ID = Object.freeze({
        M4A1: ['WeaponM4Urgi', 'WeaponM4A1', 'M4A1'],
        MP5: ['WeaponSmgMp5', 'WeaponMp5', 'MP5'],
        AX50: ['WeaponSniperAx50', 'WeaponAx50', 'AX50'],
        X16: ['WeaponPistolX16', 'WeaponX16', 'X16']
    });

    // 貼合導軌並把紅點鏡升高到適當瞄準高度
    const MOUNT_CONFIGS = Object.freeze({
        M4A1: {
            opticPos: { x: 0.0, y: 0.042, z: -0.042 },
            opticRot: { x: 0.0, y: 0.0, z: 0.0 },
            opticScale: 1.0,
            laserPos: { x: 0.032, y: 0.014, z: -0.345 },
            laserScale: 1.0,
            laserRot: { x: 0.0, y: 0.0, z: -Math.PI * 0.5 },
            fovFactor: 0.80
        },
        MP5: {
            opticPos: { x: 0.0, y: 0.038, z: -0.068 },
            opticRot: { x: 0.0, y: 0.0, z: 0.0 },
            opticScale: 0.94,
            laserPos: { x: 0.026, y: 0.013, z: -0.265 },
            laserScale: 0.88,
            laserRot: { x: 0.0, y: 0.0, z: -Math.PI * 0.5 },
            fovFactor: 0.82
        },
        AX50: {
            opticPos: { x: 0.0, y: 0.040, z: -0.088 },
            opticRot: { x: 0.0, y: 0.0, z: 0.0 },
            opticScale: 1.0,
            laserPos: { x: 0.030, y: 0.014, z: -0.455 },
            laserScale: 0.96,
            laserRot: { x: 0.0, y: 0.0, z: -Math.PI * 0.5 },
            fovFactor: 0.92
        },
        X16: {
            opticPos: { x: 0.0, y: 0.028, z: -0.068 },
            opticRot: { x: 0.0, y: 0.0, z: 0.0 },
            opticScale: 0.62,
            laserPos: { x: 0.0165, y: -0.004, z: -0.118 },
            laserScale: 0.46,
            laserRot: { x: 0.0, y: 0.0, z: -Math.PI * 0.5 },
            fovFactor: 0.88
        }
    });

    const IRON_SIGHT_NAME_PATTERN = /(iron|sight|front.?post|rear.?aperture|diopter|hood|notch|blade)/i;
    const PROTECTED_NAME_PATTERN = /(optic|holo|scope|laser|peq|reticle|glass|rail|receiver|barrel|bolt|stock|grip|mag)/i;

    function clamp(val, minVal, maxVal) {
        if (typeof val !== 'number' || Number.isNaN(val)) return minVal;
        if (val < minVal) return minVal;
        if (val > maxVal) return maxVal;
        return val;
    }

    function lerp(a, b, t) {
        return a + (b - a) * t;
    }

    function resolveWeaponModule(weaponId) {
        const keys = WEAPON_KEYS_BY_ID[weaponId] || [];
        for (let i = 0; i < keys.length; i++) {
            const mod = TacticalWarfare[keys[i]];
            if (mod && (mod.weaponBodyGroup || mod.rootGroup)) {
                return mod;
            }
        }
        return null;
    }

    function createAnodizedMetalMaps(THREE, opts) {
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

        let seed = (cfg.seed || 5109) >>> 0;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        const base = cfg.baseRgb || [36, 40, 46];
        const amp = typeof cfg.contrastAmp === 'number' ? cfg.contrastAmp : 16;
        const cImg = cCtx.createImageData(size, size);
        const rImg = rCtx.createImageData(size, size);

        for (let y = 0; y < size; y++) {
            const streak = Math.sin(y * 1.45) * 4.0 + (rand() - 0.5) * amp;
            for (let x = 0; x < size; x++) {
                const micro = Math.cos(x * 0.55 + y * 0.31) * 2.2 + (rand() - 0.5) * (amp * 0.6);
                const d = streak + micro;
                const o = (y * size + x) * 4;

                cImg.data[o] = clamp(base[0] + d, 12, 248);
                cImg.data[o + 1] = clamp(base[1] + d, 12, 248);
                cImg.data[o + 2] = clamp(base[2] + d, 12, 248);
                cImg.data[o + 3] = 255;

                const rough = clamp(82 - d * 2.0, 22, 185);
                rImg.data[o] = rough;
                rImg.data[o + 1] = rough;
                rImg.data[o + 2] = rough;
                rImg.data[o + 3] = 255;
            }
        }

        cCtx.putImageData(cImg, 0, 0);
        rCtx.putImageData(rImg, 0, 0);

        const map = new THREE.CanvasTexture(cCanvas);
        const roughnessMap = new THREE.CanvasTexture(rCanvas);
        if (THREE.SRGBColorSpace) {
            map.colorSpace = THREE.SRGBColorSpace;
        }
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
        map.repeat.set(2, 2);
        roughnessMap.repeat.set(2, 2);

        return { map, roughnessMap };
    }

    function createOpticalCoatingTexture(THREE, opts) {
        if (!THREE || typeof document === 'undefined') return null;
        const cfg = opts || {};
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.clearRect(0, 0, size, size);

        const grad = ctx.createLinearGradient(0, 0, size, size);
        grad.addColorStop(0.0, cfg.c0 || 'rgba(72, 215, 225, 0.36)');
        grad.addColorStop(0.32, 'rgba(255, 255, 255, 0.05)');
        grad.addColorStop(0.55, cfg.c1 || 'rgba(155, 95, 235, 0.30)');
        grad.addColorStop(0.82, 'rgba(255, 255, 255, 0.16)');
        grad.addColorStop(1.0, cfg.c2 || 'rgba(72, 215, 225, 0.34)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        ctx.save();
        ctx.translate(size * 0.5, size * 0.5);
        ctx.rotate(-0.55);
        const sheen = ctx.createLinearGradient(-120, 0, 120, 0);
        sheen.addColorStop(0.0, 'rgba(255, 255, 255, 0.0)');
        sheen.addColorStop(0.45, 'rgba(220, 250, 255, 0.40)');
        sheen.addColorStop(0.52, 'rgba(255, 255, 255, 0.62)');
        sheen.addColorStop(0.60, 'rgba(180, 235, 255, 0.24)');
        sheen.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
        ctx.fillStyle = sheen;
        ctx.fillRect(-130, -140, 260, 280);
        ctx.restore();

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        return tex;
    }

    function createRedDotReticleTexture(THREE) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.clearRect(0, 0, size, size);
        const cx = size * 0.5;
        const cy = size * 0.5;

        ctx.save();
        ctx.shadowColor = 'rgba(255, 24, 24, 1.0)';
        ctx.shadowBlur = 12;

        ctx.strokeStyle = 'rgba(255, 52, 52, 0.72)';
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.arc(cx, cy, size * 0.22, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = 'rgba(255, 58, 58, 1.0)';
        ctx.beginPath();
        ctx.arc(cx, cy, 7.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 240, 240, 0.96)';
        ctx.beginPath();
        ctx.arc(cx, cy, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        return tex;
    }

    function createLaserFlareTexture(THREE) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const cx = size * 0.5;
        const cy = size * 0.5;
        const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, size * 0.5);
        grad.addColorStop(0.0, 'rgba(255, 240, 240, 1.0)');
        grad.addColorStop(0.22, 'rgba(255, 40, 40, 0.95)');
        grad.addColorStop(0.55, 'rgba(220, 12, 12, 0.38)');
        grad.addColorStop(1.0, 'rgba(180, 0, 0, 0.0)');

        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        return tex;
    }

    class WeaponOpticsLaser {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.weaponParent = null;
            this.camera = null;
            this.renderer = null;
            this.physics = null;

            this.activeWeaponId = 'M4A1';
            this.opticId = 'none';
            this.laserId = 'none';
            this.isAiming = false;

            this._opticGroup = null;
            this._redDotAssembly = null;
            this._redDotCenterY = 0.0365;
            this._sniperScopeAssembly = null;
            this._sniperOcularAnchor = null;
            this._redDotReticleMesh = null;
            this._redDotGlassMesh = null;
            this._sniperFrontGlass = null;
            this._sniperRearGlass = null;

            this._scopeRenderTarget = null;
            this._scopeZoomCamera = null;
            this._scopeReadCanvas = null;
            this._scopeReadCtx = null;
            this._scopeZoomImgEl = null;
            this._scopeWindowBoxEl = null;

            this._laserGroup = null;
            this._laserBeam = null;
            this._laserCoreBeam = null;
            this._laserBeamMat = null;
            this._laserCoreMat = null;
            this._laserDotGroup = null;
            this._laserDotCore = null;
            this._laserDotFlareSprite = null;
            this._laserDotFlareMat = null;
            this._laserDotLight = null;

            this._hiddenIronSights = [];

            this._geometries = [];
            this._materials = [];
            this._textures = [];
            this._unsubscribers = [];

            this._scopeOverlayEl = null;
            this._baseFov = null;
            this._shakeOffsetX = 0;
            this._shakeOffsetY = 0;
            this._firePulse = 0;
            this._firePhase = 0;

            this._tmpOrigin = null;
            this._tmpDir = null;
            this._tmpHit = null;
            this._tmpNormal = null;
            this._tmpScopePos = null;
            this._tmpScopeQuat = null;
            this._tmpAnchorWorld = null;
            this._tmpProj = null;
        }

        _trackGeo(geo) {
            if (geo) this._geometries.push(geo);
            return geo;
        }

        _trackMat(mat) {
            if (mat) this._materials.push(mat);
            return mat;
        }

        _trackTex(tex) {
            if (tex) this._textures.push(tex);
            return tex;
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) return this;

            const opts = options || {};
            const rc = opts.rendererCore || TacticalWarfare.RendererCore || null;
            this.scene = opts.worldScene || opts.scene || (rc && typeof rc.getScene === 'function' ? rc.getScene() : null);
            this.camera = opts.camera || (rc && typeof rc.getCamera === 'function' ? rc.getCamera() : null);
            this.weaponParent = opts.weaponParent || (rc && typeof rc.getWeaponCamera === 'function' ? rc.getWeaponCamera() : this.camera);
            this.renderer = opts.renderer || (rc && typeof rc.getRenderer === 'function' ? rc.getRenderer() : (rc && rc.renderer)) || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;

            if (this.camera && typeof this.camera.fov === 'number' && this._baseFov === null) {
                this._baseFov = this.camera.fov;
            }

            this._tmpOrigin = new THREE.Vector3();
            this._tmpDir = new THREE.Vector3();
            this._tmpHit = new THREE.Vector3();
            this._tmpNormal = new THREE.Vector3(0, 1, 0);
            this._tmpScopePos = new THREE.Vector3();
            this._tmpScopeQuat = new THREE.Quaternion();
            this._tmpAnchorWorld = new THREE.Vector3();
            this._tmpProj = new THREE.Vector3();

            this.clear();
            this._buildOpticAssemblies(THREE);
            this._buildPeq15AndDotAssemblies(THREE);
            this._initScopeOpticalZoom(THREE);
            this._ensureSniperScopeReticleOverlay();
            this._syncAttachmentsFromState();
            this._reparentToActiveWeapon();

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        _initScopeOpticalZoom(THREE) {
            if (!THREE || typeof document === 'undefined') return;

            this._scopeZoomCamera = new THREE.PerspectiveCamera(11.5, 1, 0.2, 360);

            if (typeof THREE.WebGLRenderTarget === 'function') {
                this._scopeRenderTarget = new THREE.WebGLRenderTarget(384, 384, {
                    minFilter: THREE.LinearFilter,
                    magFilter: THREE.LinearFilter,
                    format: THREE.RGBAFormat
                });
            }

            const readCanvas = document.createElement('canvas');
            readCanvas.width = 384;
            readCanvas.height = 384;
            this._scopeReadCanvas = readCanvas;
            this._scopeReadCtx = readCanvas.getContext('2d');
        }

        _restoreHiddenIronSights() {
            for (let i = 0; i < this._hiddenIronSights.length; i++) {
                const entry = this._hiddenIronSights[i];
                if (entry && entry.obj) {
                    entry.obj.visible = entry.prevVisible;
                }
            }
            this._hiddenIronSights = [];
        }

        _syncIronSightsVisibility(wMod, hideForOptic) {
            if (!hideForOptic) {
                this._restoreHiddenIronSights();
                return;
            }

            const roots = [];
            if (wMod) {
                if (wMod.weaponBodyGroup && roots.indexOf(wMod.weaponBodyGroup) === -1) {
                    roots.push(wMod.weaponBodyGroup);
                }
                if (wMod.rootGroup && roots.indexOf(wMod.rootGroup) === -1) {
                    roots.push(wMod.rootGroup);
                }
            }

            const alreadyTracked = new Set(this._hiddenIronSights.map((x) => x.obj));

            for (let r = 0; r < roots.length; r++) {
                roots[r].traverse((child) => {
                    if (!child || !child.name) return;
                    if (child === this._opticGroup || child === this._laserGroup) return;
                    if (
                        (this._opticGroup && this._opticGroup.children.indexOf(child) !== -1) ||
                        (this._laserGroup && this._laserGroup.children.indexOf(child) !== -1)
                    ) {
                        return;
                    }
                    if (PROTECTED_NAME_PATTERN.test(child.name)) return;
                    if (!IRON_SIGHT_NAME_PATTERN.test(child.name)) return;
                    if (alreadyTracked.has(child)) return;

                    this._hiddenIronSights.push({
                        obj: child,
                        prevVisible: child.visible
                    });
                    alreadyTracked.add(child);
                    child.visible = false;
                });
            }
        }

        _buildOpticAssemblies(THREE) {
            const blackMaps = createAnodizedMetalMaps(THREE, {
                seed: 8801,
                baseRgb: [42, 46, 54],
                contrastAmp: 16
            });
            const fdeMaps = createAnodizedMetalMaps(THREE, {
                seed: 8802,
                baseRgb: [164, 130, 80],
                contrastAmp: 15
            });
            const steelMaps = createAnodizedMetalMaps(THREE, {
                seed: 8803,
                baseRgb: [196, 204, 216],
                contrastAmp: 12
            });

            this._trackTex(blackMaps.map);
            this._trackTex(blackMaps.roughnessMap);
            this._trackTex(fdeMaps.map);
            this._trackTex(fdeMaps.roughnessMap);
            this._trackTex(steelMaps.map);
            this._trackTex(steelMaps.roughnessMap);

            const redDotCoatTex = this._trackTex(createOpticalCoatingTexture(THREE, {
                c0: 'rgba(85, 225, 240, 0.36)',
                c1: 'rgba(175, 110, 245, 0.26)',
                c2: 'rgba(85, 225, 240, 0.32)'
            }));

            const scopeCoatTex = this._trackTex(createOpticalCoatingTexture(THREE, {
                c0: 'rgba(55, 215, 175, 0.42)',
                c1: 'rgba(140, 90, 230, 0.30)',
                c2: 'rgba(65, 200, 190, 0.36)'
            }));

            const hoodMat = this._trackMat(new THREE.MeshPhysicalMaterial({
                color: 0xffffff,
                map: blackMaps.map,
                roughnessMap: blackMaps.roughnessMap,
                roughness: 0.25,
                metalness: 0.92,
                clearcoat: 0.35,
                clearcoatRoughness: 0.18,
                envMapIntensity: 1.8
            }));

            const skeletonMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: steelMaps.map,
                roughnessMap: steelMaps.roughnessMap,
                roughness: 0.24,
                metalness: 0.92,
                envMapIntensity: 1.85
            }));

            const scopeTubeMat = this._trackMat(new THREE.MeshPhysicalMaterial({
                color: 0xffffff,
                map: fdeMaps.map,
                roughnessMap: fdeMaps.roughnessMap,
                roughness: 0.22,
                metalness: 0.90,
                clearcoat: 0.4,
                clearcoatRoughness: 0.16,
                envMapIntensity: 1.75
            }));

            const hardwareMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: steelMaps.map,
                roughnessMap: steelMaps.roughnessMap,
                roughness: 0.20,
                metalness: 0.95,
                envMapIntensity: 1.85
            }));

            const redDotGlassMat = this._trackMat(new THREE.MeshPhysicalMaterial({
                color: 0xdaf8ff,
                map: redDotCoatTex,
                transparent: true,
                opacity: 0.28,
                roughness: 0.04,
                metalness: 0.24,
                ior: 1.56,
                reflectivity: 0.92,
                clearcoat: 1.0,
                clearcoatRoughness: 0.02,
                depthWrite: false,
                side: THREE.DoubleSide
            }));

            const scopeLensMat = this._trackMat(new THREE.MeshPhysicalMaterial({
                color: 0x56e0be,
                map: scopeCoatTex,
                emissive: 0x0c2e26,
                emissiveIntensity: 0.45,
                transparent: true,
                opacity: 0.42,
                roughness: 0.04,
                metalness: 0.3,
                ior: 1.65,
                reflectivity: 0.95,
                clearcoat: 1.0,
                clearcoatRoughness: 0.02,
                depthWrite: false,
                side: THREE.DoubleSide
            }));

            const redDotTex = this._trackTex(createRedDotReticleTexture(THREE));
            const redDotMat = this._trackMat(new THREE.MeshBasicMaterial({
                map: redDotTex,
                color: 0xff3232,
                transparent: true,
                opacity: 1.0,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                side: THREE.DoubleSide
            }));

            const opticGroup = new THREE.Group();
            opticGroup.name = 'WeaponOpticPrecisionGroup';
            opticGroup.visible = false;

            // 骨架式高座嫁接橋 + 升高紅點鏡（底部 y=0 貼合導軌，立柱與斜撐骨架升高到 riserTopY = 0.022）
            const redDotAssembly = new THREE.Group();
            redDotAssembly.name = 'SkeletonRiserRedDotAssembly';

            const riserTopY = 0.022;
            const dotCenterY = riserTopY + 0.0145;
            this._redDotCenterY = dotCenterY;

            // 1) 前後骨架導軌夾座（底部 y=0 貼合導軌，中間留空）
            for (const fz of [-0.023, 0.023]) {
                const footClamp = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.032, 0.0045, 0.015)),
                    hoodMat
                );
                footClamp.name = 'SkeletonFootClamp';
                footClamp.position.set(0, 0.00225, fz);
                redDotAssembly.add(footClamp);
            }

            // 快拆鎖扣與橫向螺絲
            for (const lx of [-0.017, 0.017]) {
                const qdLever = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.0035, 0.0065, 0.019)),
                    hardwareMat
                );
                qdLever.position.set(lx, 0.005, 0.005);
                redDotAssembly.add(qdLever);

                const crossPin = new THREE.Mesh(
                    this._trackGeo(new THREE.CylinderGeometry(0.002, 0.002, 0.0048, 12)).rotateZ(Math.PI / 2),
                    hardwareMat
                );
                crossPin.position.set(lx, 0.012, -0.023);
                redDotAssembly.add(crossPin);
            }

            // 2) 左右骨架立柱、頂樑與斜撐（升高後的骨架結構）
            for (const sx of [-0.013, 0.013]) {
                const frontStrut = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.0042, riserTopY, 0.0065)),
                    skeletonMat
                );
                frontStrut.name = 'SkeletonFrontStrut';
                frontStrut.position.set(sx, riserTopY * 0.5, -0.024);
                redDotAssembly.add(frontStrut);

                const rearStrut = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.0042, riserTopY, 0.0065)),
                    skeletonMat
                );
                rearStrut.name = 'SkeletonRearStrut';
                rearStrut.position.set(sx, riserTopY * 0.5, 0.024);
                redDotAssembly.add(rearStrut);

                const topRailBeam = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.0042, 0.0038, 0.056)),
                    skeletonMat
                );
                topRailBeam.name = 'SkeletonTopBeam';
                topRailBeam.position.set(sx, riserTopY - 0.0019, 0);
                redDotAssembly.add(topRailBeam);

                const diagBrace = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.0036, 0.0034, 0.052)),
                    skeletonMat
                );
                diagBrace.name = 'SkeletonDiagonalBrace';
                diagBrace.position.set(sx, riserTopY * 0.52, 0);
                diagBrace.rotation.x = -0.34;
                redDotAssembly.add(diagBrace);
            }

            // 前後骨架承托台
            for (const pz of [-0.019, 0.019]) {
                const topPad = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.028, 0.0038, 0.015)),
                    hoodMat
                );
                topPad.position.set(0, riserTopY, pz);
                redDotAssembly.add(topPad);
            }

            // 3) 圓筒紅點鏡本體（緊貼升高的骨架座上方）
            for (const sz of [-0.012, 0.012]) {
                const cradle = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.018, 0.010, 0.012)),
                    hoodMat
                );
                cradle.position.set(0, riserTopY + 0.004, sz);
                redDotAssembly.add(cradle);
            }

            const dotBodyTube = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.054, 28, 1, true)).rotateX(Math.PI / 2),
                hoodMat
            );
            dotBodyTube.position.set(0, dotCenterY, 0);
            redDotAssembly.add(dotBodyTube);

            for (const fz of [-0.027, 0.027]) {
                const rim = new THREE.Mesh(
                    this._trackGeo(new THREE.TorusGeometry(0.0147, 0.0014, 12, 28)),
                    hardwareMat
                );
                rim.position.set(0, dotCenterY, fz);
                redDotAssembly.add(rim);
            }

            const dotWindCap = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.005, 0.005, 0.006, 18)).rotateZ(Math.PI / 2),
                hardwareMat
            );
            dotWindCap.position.set(0.018, dotCenterY, 0.0);
            redDotAssembly.add(dotWindCap);

            const dotElevCap = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.005, 0.005, 0.006, 18)),
                hardwareMat
            );
            dotElevCap.position.set(0.0, dotCenterY + 0.018, 0.0);
            redDotAssembly.add(dotElevCap);

            const dotGlass = new THREE.Mesh(
                this._trackGeo(new THREE.CircleGeometry(0.0132, 24)),
                redDotGlassMat
            );
            dotGlass.name = 'RedDotCoatedLens';
            dotGlass.position.set(0, dotCenterY, 0.0255);
            dotGlass.renderOrder = 10;
            redDotAssembly.add(dotGlass);
            this._redDotGlassMesh = dotGlass;

            const dotReticle = new THREE.Mesh(
                this._trackGeo(new THREE.PlaneGeometry(0.0185, 0.0185)),
                redDotMat
            );
            dotReticle.name = 'RedDotCrispReticle';
            dotReticle.position.set(0, dotCenterY, 0.0);
            dotReticle.renderOrder = 14;
            redDotAssembly.add(dotReticle);
            this._redDotReticleMesh = dotReticle;

            opticGroup.add(redDotAssembly);
            this._redDotAssembly = redDotAssembly;

            // 完整狙擊鏡組件
            const sniperAssembly = new THREE.Group();
            sniperAssembly.name = 'SniperScope5_25Assembly';
            sniperAssembly.visible = false;

            const scopeAxisY = 0.024;

            const scopeBaseRail = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.030, 0.0055, 0.118)),
                hoodMat
            );
            scopeBaseRail.position.set(0, 0.00275, -0.006);
            sniperAssembly.add(scopeBaseRail);

            for (const rz of [-0.048, 0.036]) {
                const ringBase = new THREE.Mesh(
                    this._trackGeo(new THREE.BoxGeometry(0.034, 0.0085, 0.020)),
                    hoodMat
                );
                ringBase.position.set(0, 0.009, rz);
                sniperAssembly.add(ringBase);

                const ringLower = new THREE.Mesh(
                    this._trackGeo(new THREE.CylinderGeometry(0.0158, 0.0158, 0.018, 26, 1, false, Math.PI * 0.5, Math.PI)).rotateX(Math.PI / 2).rotateZ(Math.PI),
                    hoodMat
                );
                ringLower.position.set(0, scopeAxisY, rz);
                sniperAssembly.add(ringLower);

                const ringUpper = new THREE.Mesh(
                    this._trackGeo(new THREE.CylinderGeometry(0.0158, 0.0158, 0.018, 26, 1, false, -Math.PI * 0.5, Math.PI)).rotateX(Math.PI / 2).rotateZ(Math.PI),
                    hoodMat
                );
                ringUpper.position.set(0, scopeAxisY, rz);
                sniperAssembly.add(ringUpper);

                for (const sx of [-0.0172, 0.0172]) {
                    const flange = new THREE.Mesh(
                        this._trackGeo(new THREE.BoxGeometry(0.0045, 0.015, 0.018)),
                        hoodMat
                    );
                    flange.position.set(sx, scopeAxisY, rz);
                    sniperAssembly.add(flange);

                    for (const by of [scopeAxisY - 0.005, scopeAxisY + 0.005]) {
                        const bolt = new THREE.Mesh(
                            this._trackGeo(new THREE.CylinderGeometry(0.0019, 0.0019, 0.005, 12)).rotateZ(Math.PI / 2),
                            hardwareMat
                        );
                        bolt.position.set(sx + (sx > 0 ? 0.002 : -0.002), by, rz);
                        sniperAssembly.add(bolt);
                    }
                }
            }

            const mainTube = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.142, 30, 1, false)).rotateX(Math.PI / 2),
                scopeTubeMat
            );
            mainTube.position.set(0, scopeAxisY, -0.006);
            sniperAssembly.add(mainTube);

            for (const cz of [-0.076, 0.064]) {
                const collar = new THREE.Mesh(
                    this._trackGeo(new THREE.CylinderGeometry(0.0155, 0.0155, 0.007, 28, 1, false)).rotateX(Math.PI / 2),
                    hoodMat
                );
                collar.position.set(0, scopeAxisY, cz);
                sniperAssembly.add(collar);
            }

            const ocularBell = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0172, 0.0145, 0.048, 30, 1, false)).rotateX(Math.PI / 2),
                scopeTubeMat
            );
            ocularBell.position.set(0, scopeAxisY, 0.086);
            sniperAssembly.add(ocularBell);

            const ocularLip = new THREE.Mesh(
                this._trackGeo(new THREE.TorusGeometry(0.0168, 0.0016, 12, 30)),
                hoodMat
            );
            ocularLip.position.set(0, scopeAxisY, 0.110);
            sniperAssembly.add(ocularLip);

            const magRing = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0178, 0.0178, 0.012, 30, 1, false)).rotateX(Math.PI / 2),
                hoodMat
            );
            magRing.position.set(0, scopeAxisY, 0.068);
            sniperAssembly.add(magRing);

            const magThrowLever = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.0042, 0.0055, 0.019)),
                hardwareMat
            );
            magThrowLever.position.set(-0.0195, scopeAxisY + 0.003, 0.068);
            magThrowLever.rotation.z = 0.35;
            sniperAssembly.add(magThrowLever);

            const objectiveBell = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0235, 0.0148, 0.070, 32, 1, false)).rotateX(Math.PI / 2),
                scopeTubeMat
            );
            objectiveBell.position.set(0, scopeAxisY, -0.110);
            sniperAssembly.add(objectiveBell);

            const sunshade = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.046, 32, 1, false)).rotateX(Math.PI / 2),
                hoodMat
            );
            sunshade.position.set(0, scopeAxisY, -0.167);
            sniperAssembly.add(sunshade);

            const objRim = new THREE.Mesh(
                this._trackGeo(new THREE.TorusGeometry(0.0236, 0.0016, 12, 32)),
                hardwareMat
            );
            objRim.position.set(0, scopeAxisY, -0.190);
            sniperAssembly.add(objRim);

            const objGlass = new THREE.Mesh(
                this._trackGeo(new THREE.CircleGeometry(0.0216, 28)),
                scopeLensMat
            );
            objGlass.name = 'SniperObjectiveCoatedLens';
            objGlass.position.set(0, scopeAxisY, -0.188);
            sniperAssembly.add(objGlass);
            this._sniperFrontGlass = objGlass;

            const occGlass = new THREE.Mesh(
                this._trackGeo(new THREE.CircleGeometry(0.0154, 24)),
                scopeLensMat
            );
            occGlass.name = 'SniperOcularCoatedLens';
            occGlass.position.set(0, scopeAxisY, 0.108);
            sniperAssembly.add(occGlass);
            this._sniperRearGlass = occGlass;

            const elevBase = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0128, 0.0138, 0.0055, 24)),
                hoodMat
            );
            elevBase.position.set(0, scopeAxisY + 0.016, -0.008);
            sniperAssembly.add(elevBase);

            const elevTower = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0115, 0.0115, 0.016, 24)),
                hoodMat
            );
            elevTower.position.set(0, scopeAxisY + 0.024, -0.008);
            sniperAssembly.add(elevTower);

            const elevCap = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0122, 0.0122, 0.005, 24)),
                hardwareMat
            );
            elevCap.position.set(0, scopeAxisY + 0.034, -0.008);
            sniperAssembly.add(elevCap);

            const windBase = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0122, 0.0132, 0.0055, 22)).rotateZ(Math.PI / 2),
                hoodMat
            );
            windBase.position.set(0.0165, scopeAxisY, -0.008);
            sniperAssembly.add(windBase);

            const windTower = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.011, 0.011, 0.015, 22)).rotateZ(Math.PI / 2),
                hoodMat
            );
            windTower.position.set(0.024, scopeAxisY, -0.008);
            sniperAssembly.add(windTower);

            const parallaxKnob = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0108, 0.0108, 0.015, 22)).rotateZ(Math.PI / 2),
                hoodMat
            );
            parallaxKnob.position.set(-0.0215, scopeAxisY, -0.092);
            sniperAssembly.add(parallaxKnob);

            const ocularAnchor = new THREE.Object3D();
            ocularAnchor.name = 'SniperScopeOpticalAxisAnchor';
            ocularAnchor.position.set(0, scopeAxisY, 0.112);
            sniperAssembly.add(ocularAnchor);
            this._sniperOcularAnchor = ocularAnchor;

            opticGroup.add(sniperAssembly);
            this._sniperScopeAssembly = sniperAssembly;

            this._opticGroup = opticGroup;
        }

        _buildPeq15AndDotAssemblies(THREE) {
            const peqMaps = createAnodizedMetalMaps(THREE, {
                seed: 9901,
                baseRgb: [152, 118, 70],
                contrastAmp: 16
            });
            const darkMaps = createAnodizedMetalMaps(THREE, {
                seed: 9902,
                baseRgb: [28, 32, 38],
                contrastAmp: 14
            });

            this._trackTex(peqMaps.map);
            this._trackTex(peqMaps.roughnessMap);
            this._trackTex(darkMaps.map);
            this._trackTex(darkMaps.roughnessMap);

            const peqBodyMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: peqMaps.map,
                roughnessMap: peqMaps.roughnessMap,
                roughness: 0.30,
                metalness: 0.86,
                envMapIntensity: 1.5
            }));

            const clampMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0xffffff,
                map: darkMaps.map,
                roughnessMap: darkMaps.roughnessMap,
                roughness: 0.25,
                metalness: 0.94,
                envMapIntensity: 1.65
            }));

            const boreMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0x090b0e,
                roughness: 0.45,
                metalness: 0.8
            }));

            const redEmitterMat = this._trackMat(new THREE.MeshBasicMaterial({
                color: 0xff2222
            }));

            const irLensMat = this._trackMat(new THREE.MeshStandardMaterial({
                color: 0x2a0912,
                emissive: 0x160308,
                roughness: 0.14,
                metalness: 0.35
            }));

            this._laserBeamMat = this._trackMat(new THREE.MeshBasicMaterial({
                color: 0xff1a1a,
                transparent: true,
                opacity: 0.36,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                side: THREE.DoubleSide
            }));

            this._laserCoreMat = this._trackMat(new THREE.MeshBasicMaterial({
                color: 0xff6b6b,
                transparent: true,
                opacity: 0.72,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                side: THREE.DoubleSide
            }));

            const laserGroup = new THREE.Group();
            laserGroup.name = 'Peq15RightSideLaserGroup';
            laserGroup.visible = false;

            const railClamp = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.036, 0.008, 0.068)),
                clampMat
            );
            railClamp.position.set(0, 0.004, 0);
            laserGroup.add(railClamp);

            const thumbScrew = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0055, 0.0055, 0.012, 12)).rotateZ(Math.PI / 2),
                clampMat
            );
            thumbScrew.position.set(0.022, 0.005, -0.008);
            laserGroup.add(thumbScrew);

            const bodyMain = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.044, 0.022, 0.088)),
                peqBodyMat
            );
            bodyMain.position.set(0, 0.018, 0.002);
            laserGroup.add(bodyMain);

            const frontBezel = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.046, 0.024, 0.010)),
                clampMat
            );
            frontBezel.position.set(0, 0.018, -0.044);
            laserGroup.add(frontBezel);

            const fireButton = new THREE.Mesh(
                this._trackGeo(new THREE.BoxGeometry(0.026, 0.005, 0.028)),
                clampMat
            );
            fireButton.position.set(0, 0.031, 0.016);
            laserGroup.add(fireButton);

            const modeDial = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0075, 0.0075, 0.006, 16)),
                clampMat
            );
            modeDial.position.set(0, 0.031, -0.014);
            laserGroup.add(modeDial);

            for (const bx of [-0.012, 0.012]) {
                const bore = new THREE.Mesh(
                    this._trackGeo(new THREE.CylinderGeometry(0.0046, 0.0046, 0.006, 14)).rotateX(Math.PI / 2),
                    boreMat
                );
                bore.position.set(bx, 0.018, -0.049);
                laserGroup.add(bore);
            }

            const visLaserAperture = new THREE.Mesh(
                this._trackGeo(new THREE.CircleGeometry(0.0028, 12)),
                redEmitterMat
            );
            visLaserAperture.position.set(-0.012, 0.018, -0.0522);
            laserGroup.add(visLaserAperture);

            const irLaserAperture = new THREE.Mesh(
                this._trackGeo(new THREE.CircleGeometry(0.0032, 12)),
                irLensMat
            );
            irLaserAperture.position.set(0.012, 0.018, -0.0522);
            laserGroup.add(irLaserAperture);

            const irIlluminator = new THREE.Mesh(
                this._trackGeo(new THREE.CylinderGeometry(0.0068, 0.0068, 0.008, 16)).rotateX(Math.PI / 2),
                irLensMat
            );
            irIlluminator.position.set(0, 0.018, -0.049);
            laserGroup.add(irIlluminator);

            const outerBeamGeo = this._trackGeo(new THREE.CylinderGeometry(0.0014, 0.0014, 1, 8)).rotateX(Math.PI / 2);
            outerBeamGeo.translate(0, 0, -0.5);
            const outerBeam = new THREE.Mesh(outerBeamGeo, this._laserBeamMat);
            outerBeam.name = 'Peq15FineRedLaserBeam';
            outerBeam.position.set(-0.012, 0.018, -0.053);
            outerBeam.frustumCulled = false;
            outerBeam.renderOrder = 15;
            laserGroup.add(outerBeam);

            const innerCoreGeo = this._trackGeo(new THREE.CylinderGeometry(0.00055, 0.00055, 1, 6)).rotateX(Math.PI / 2);
            innerCoreGeo.translate(0, 0, -0.5);
            const innerCoreBeam = new THREE.Mesh(innerCoreGeo, this._laserCoreMat);
            innerCoreBeam.name = 'Peq15FineRedLaserCore';
            innerCoreBeam.position.set(-0.012, 0.018, -0.053);
            innerCoreBeam.frustumCulled = false;
            innerCoreBeam.renderOrder = 16;
            laserGroup.add(innerCoreBeam);

            this._laserGroup = laserGroup;
            this._laserBeam = outerBeam;
            this._laserCoreBeam = innerCoreBeam;

            const dotGroup = new THREE.Group();
            dotGroup.name = 'Peq15ImpactRedDotGroup';
            dotGroup.visible = false;

            const dotCoreMat = this._trackMat(new THREE.MeshBasicMaterial({
                color: 0xffffff,
                transparent: true,
                opacity: 0.98,
                depthWrite: false,
                blending: THREE.AdditiveBlending
            }));
            const dotCore = new THREE.Mesh(
                this._trackGeo(new THREE.SphereGeometry(0.0065, 12, 12)),
                dotCoreMat
            );
            dotCore.renderOrder = 20;
            dotGroup.add(dotCore);

            const flareTex = this._trackTex(createLaserFlareTexture(THREE));
            const flareMat = this._trackMat(new THREE.SpriteMaterial({
                map: flareTex,
                color: 0xff2828,
                transparent: true,
                opacity: 0.92,
                depthWrite: false,
                blending: THREE.AdditiveBlending
            }));
            const flareSprite = new THREE.Sprite(flareMat);
            flareSprite.scale.set(0.065, 0.065, 1);
            flareSprite.renderOrder = 21;
            dotGroup.add(flareSprite);

            if (typeof THREE.PointLight === 'function') {
                const dotLight = new THREE.PointLight(0xff2424, 1.35, 1.4, 2.0);
                dotLight.position.set(0, 0.015, 0);
                dotGroup.add(dotLight);
                this._laserDotLight = dotLight;
            }

            this._laserDotGroup = dotGroup;
            this._laserDotCore = dotCore;
            this._laserDotFlareSprite = flareSprite;
            this._laserDotFlareMat = flareMat;
        }

        _ensureSniperScopeReticleOverlay() {
            if (typeof global.document === 'undefined') return;
            if (this._scopeOverlayEl) return;

            const doc = global.document;
            const el = doc.createElement('div');
            el.id = 'tw-sniper-mil-reticle-overlay';
            el.style.cssText = [
                'position:fixed',
                'inset:0',
                'pointer-events:none',
                'z-index:38',
                'display:none',
                'background:transparent'
            ].join(';');

            const milTicks = [-4, -3, -2, -1, 1, 2, 3, 4];
            let svgMarks = '';
            for (let i = 0; i < milTicks.length; i++) {
                const m = milTicks[i];
                const offset = m * 22;
                const major = Math.abs(m) === 2 || Math.abs(m) === 4;
                const hLen = major ? 6.5 : 3.8;
                svgMarks += '<line x1="' + (200 + offset) + '" y1="' + (200 - hLen) + '" x2="' + (200 + offset) + '" y2="' + (200 + hLen) + '" stroke="rgba(240,248,245,0.92)" stroke-width="1.2"/>';
                svgMarks += '<line x1="' + (200 - hLen) + '" y1="' + (200 + offset) + '" x2="' + (200 + hLen) + '" y2="' + (200 + offset) + '" stroke="rgba(240,248,245,0.92)" stroke-width="1.2"/>';
            }

            el.innerHTML = [
                '<div id="tw-sniper-scope-window" style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:28vmin;height:28vmin;border-radius:50%;border:5px solid rgba(18,22,26,0.95);box-shadow:0 0 0 2px rgba(95,190,170,0.32),inset 0 0 20px rgba(0,0,0,0.75),0 6px 20px rgba(0,0,0,0.45);overflow:hidden;background:rgba(10,20,18,0.12);">',
                '<img id="tw-sniper-zoom-feed" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:1;filter:contrast(1.06) saturate(1.06);" />',
                '<svg viewBox="0 0 400 400" style="position:relative;z-index:2;width:100%;height:100%;">',
                '<circle cx="200" cy="200" r="196" fill="none" stroke="rgba(12,16,20,0.78)" stroke-width="6"/>',
                '<line x1="0" y1="200" x2="84" y2="200" stroke="rgba(16,20,24,0.95)" stroke-width="3.6"/>',
                '<line x1="316" y1="200" x2="400" y2="200" stroke="rgba(16,20,24,0.95)" stroke-width="3.6"/>',
                '<line x1="200" y1="0" x2="200" y2="84" stroke="rgba(16,20,24,0.95)" stroke-width="3.6"/>',
                '<line x1="200" y1="316" x2="200" y2="400" stroke="rgba(16,20,24,0.95)" stroke-width="3.6"/>',
                '<line x1="84" y1="200" x2="316" y2="200" stroke="rgba(240,248,245,0.85)" stroke-width="1.15"/>',
                '<line x1="200" y1="84" x2="200" y2="316" stroke="rgba(240,248,245,0.85)" stroke-width="1.15"/>',
                svgMarks,
                '<circle cx="200" cy="200" r="22" fill="none" stroke="rgba(255,52,52,0.55)" stroke-width="1"/>',
                '<circle cx="200" cy="200" r="2.3" fill="#ff2e2e"/>',
                '</svg>',
                '</div>'
            ].join('');

            doc.body.appendChild(el);
            this._scopeOverlayEl = el;
            this._scopeZoomImgEl = doc.getElementById('tw-sniper-zoom-feed');
            this._scopeWindowBoxEl = doc.getElementById('tw-sniper-scope-window');
        }

        _isReloadingNow() {
            const relMod = TacticalWarfare.FpReloadInspect;
            if (relMod && (relMod.isReloading || relMod.active)) {
                return true;
            }
            if (GameState && typeof GameState.get === 'function') {
                return Boolean(GameState.get('weapons.isReloading', false) || GameState.get('isReloading', false));
            }
            return false;
        }

        _triggerFireRecoilPulse(strength) {
            const amp = typeof strength === 'number' && !Number.isNaN(strength) ? strength : 1.0;
            this._firePulse = clamp(Math.max(this._firePulse, amp), 0.35, 1.5);
            this._firePhase = 0;
        }

        // 投影 3D 狙擊鏡目鏡錨點到螢幕座標，並疊加後座力／震動偏移
        _positionScopeWindowOnOcular(dt) {
            if (!this._scopeWindowBoxEl) return;

            this._firePhase += dt * 42.0;
            if (this._firePulse > 0) {
                this._firePulse = Math.max(0, this._firePulse - dt * 6.8);
            }

            let shakeX = 0;
            let shakeY = 0;
            if (this._firePulse > 0.001) {
                const env = this._firePulse;
                shakeX = Math.sin(this._firePhase * 1.45) * 14.0 * env;
                shakeY = (-Math.abs(Math.sin(this._firePhase * 0.9)) * 18.0 + Math.cos(this._firePhase * 2.1) * 6.0) * env;
            }

            const wMod = resolveWeaponModule(this.activeWeaponId);
            if (wMod) {
                const wGroup = wMod.weaponBodyGroup || wMod.rootGroup;
                if (wGroup && wGroup.position) {
                    shakeY += clamp((wGroup.position.z || 0) * 110 + (wGroup.position.y || 0) * 110, -20, 20);
                }
                if (wGroup && wGroup.rotation) {
                    shakeY += clamp((wGroup.rotation.x || 0) * 55, -18, 18);
                    shakeX += clamp(-(wGroup.rotation.y || 0) * 55, -18, 18);
                }
            }

            const followT = clamp(1 - Math.exp(-42 * dt), 0, 1);
            this._shakeOffsetX = lerp(this._shakeOffsetX, clamp(shakeX, -28, 28), followT);
            this._shakeOffsetY = lerp(this._shakeOffsetY, clamp(shakeY, -28, 28), followT);

            const vw = typeof global.innerWidth === 'number' && global.innerWidth > 0 ? global.innerWidth : 1280;
            const vh = typeof global.innerHeight === 'number' && global.innerHeight > 0 ? global.innerHeight : 720;

            let screenX = vw * 0.5;
            let screenY = vh * 0.5;

            const projCam = this.weaponParent || this.camera;
            if (this._sniperOcularAnchor && projCam && typeof projCam.updateMatrixWorld === 'function') {
                this._sniperOcularAnchor.updateMatrixWorld(true);
                projCam.updateMatrixWorld(true);
                this._sniperOcularAnchor.getWorldPosition(this._tmpAnchorWorld);
                this._tmpProj.copy(this._tmpAnchorWorld).project(projCam);

                if (Number.isFinite(this._tmpProj.x) && Number.isFinite(this._tmpProj.y)) {
                    const px = (this._tmpProj.x * 0.5 + 0.5) * vw;
                    const py = (-this._tmpProj.y * 0.5 + 0.5) * vh;
                    screenX = clamp(px, vw * 0.25, vw * 0.75);
                    screenY = clamp(py, vh * 0.25, vh * 0.75);
                }
            }

            this._scopeWindowBoxEl.style.left = (screenX + this._shakeOffsetX).toFixed(1) + 'px';
            this._scopeWindowBoxEl.style.top = (screenY + this._shakeOffsetY).toFixed(1) + 'px';
            this._scopeWindowBoxEl.style.transform = 'translate(-50%, -50%)';
        }

        _renderOpticalMagnification(isSniperZoom, dt) {
            if (!isSniperZoom) {
                if (this._scopeZoomImgEl) {
                    this._scopeZoomImgEl.style.display = 'none';
                }
                this._shakeOffsetX = 0;
                this._shakeOffsetY = 0;
                this._firePulse = 0;
                return;
            }

            if (this._scopeZoomImgEl) {
                this._scopeZoomImgEl.style.display = 'block';
            }

            this._positionScopeWindowOnOcular(dt);

            const THREE = global.THREE;
            if (!THREE || !this.scene || !this.camera || !this.renderer || !this._scopeZoomCamera || !this._scopeRenderTarget) {
                return;
            }

            if (typeof this.renderer.getRenderTarget !== 'function' || typeof this.renderer.setRenderTarget !== 'function') {
                return;
            }

            this.camera.updateMatrixWorld(true);
            this.camera.getWorldPosition(this._tmpScopePos);
            this.camera.getWorldQuaternion(this._tmpScopeQuat);

            this._scopeZoomCamera.position.copy(this._tmpScopePos);
            this._scopeZoomCamera.quaternion.copy(this._tmpScopeQuat);
            this._scopeZoomCamera.rotateY(this._shakeOffsetX * 0.0005);
            this._scopeZoomCamera.rotateX(-this._shakeOffsetY * 0.0005);
            this._scopeZoomCamera.fov = 11.5;
            this._scopeZoomCamera.aspect = 1;
            this._scopeZoomCamera.updateProjectionMatrix();

            const hiddenObjs = [];
            const entries = [
                TacticalWarfare.WeaponM4Urgi, TacticalWarfare.WeaponM4A1, TacticalWarfare.M4A1,
                TacticalWarfare.WeaponSmgMp5, TacticalWarfare.WeaponMp5, TacticalWarfare.MP5,
                TacticalWarfare.WeaponSniperAx50, TacticalWarfare.WeaponAx50, TacticalWarfare.AX50,
                TacticalWarfare.WeaponPistolX16, TacticalWarfare.WeaponX16, TacticalWarfare.X16,
                TacticalWarfare.FpHandsAnatomy, TacticalWarfare.fpHandsAnatomy
            ];
            for (let i = 0; i < entries.length; i++) {
                const mod = entries[i];
                const g = mod && (mod.rootGroup || (mod.dualArmRig && mod.dualArmRig.rigRootGroup));
                if (g && g.visible) {
                    hiddenObjs.push(g);
                    g.visible = false;
                }
            }

            const prevTarget = this.renderer.getRenderTarget();
            try {
                this.renderer.setRenderTarget(this._scopeRenderTarget);
                this.renderer.clear();
                this.renderer.render(this.scene, this._scopeZoomCamera);

                if (
                    this._scopeReadCtx &&
                    this._scopeZoomImgEl &&
                    typeof this.renderer.readRenderTargetPixels === 'function'
                ) {
                    const size = 384;
                    const pixels = new Uint8Array(size * size * 4);
                    this.renderer.readRenderTargetPixels(this._scopeRenderTarget, 0, 0, size, size, pixels);
                    const imgData = this._scopeReadCtx.createImageData(size, size);
                    for (let y = 0; y < size; y++) {
                        const srcRow = (size - 1 - y) * size * 4;
                        const dstRow = y * size * 4;
                        imgData.data.set(pixels.subarray(srcRow, srcRow + size * 4), dstRow);
                    }
                    this._scopeReadCtx.putImageData(imgData, 0, 0);
                    this._scopeZoomImgEl.src = this._scopeReadCanvas.toDataURL('image/png');
                }
            } catch (_e) {
            } finally {
                this.renderer.setRenderTarget(prevTarget);
                for (let i = 0; i < hiddenObjs.length; i++) {
                    hiddenObjs[i].visible = true;
                }
            }
        }

        _syncAttachmentsFromState() {
            if (!GameState || typeof GameState.get !== 'function') return;
            const att = typeof GameState.getWeaponAttachments === 'function'
                ? GameState.getWeaponAttachments(this.activeWeaponId)
                : null;
            const nextOptic = (att && att.optic) || GameState.get('gunsmith.optic', this.opticId) || 'none';
            const nextLaser = (att && att.laser) || GameState.get('gunsmith.laser', this.laserId) || 'none';
            this.opticId = String(nextOptic);
            this.laserId = String(nextLaser);
        }

        _isSniperScopeEquipped() {
            const o = String(this.opticId || '').toLowerCase();
            return o.indexOf('sniper') !== -1 || o.indexOf('scope') !== -1 || o.indexOf('8x') !== -1 || o.indexOf('6x') !== -1 || o.indexOf('5-25') !== -1;
        }

        _reparentToActiveWeapon() {
            if (!this._opticGroup || !this._laserGroup) return;

            const phase = GameState && typeof GameState.get === 'function'
                ? String(GameState.get('phase', 'lobby')).toLowerCase()
                : 'lobby';
            const inCombat = phase === 'combat';

            const wMod = resolveWeaponModule(this.activeWeaponId);
            const mountTarget = (wMod && (wMod.weaponBodyGroup || wMod.rootGroup)) || null;
            const cfg = MOUNT_CONFIGS[this.activeWeaponId] || MOUNT_CONFIGS.M4A1;

            const hasOptic = Boolean(inCombat && mountTarget && this.opticId && this.opticId !== 'none');
            const hasLaser = Boolean(inCombat && mountTarget && this.laserId && this.laserId !== 'none');

            this._opticGroup.visible = hasOptic;
            this._laserGroup.visible = hasLaser;

            if (mountTarget) {
                if (this._opticGroup.parent !== mountTarget) {
                    if (this._opticGroup.parent) this._opticGroup.parent.remove(this._opticGroup);
                    mountTarget.add(this._opticGroup);
                }
                if (this._laserGroup.parent !== mountTarget) {
                    if (this._laserGroup.parent) this._laserGroup.parent.remove(this._laserGroup);
                    mountTarget.add(this._laserGroup);
                }

                this._opticGroup.position.set(cfg.opticPos.x, cfg.opticPos.y, cfg.opticPos.z);
                if (cfg.opticRot) {
                    this._opticGroup.rotation.set(cfg.opticRot.x, cfg.opticRot.y, cfg.opticRot.z);
                }
                this._opticGroup.scale.setScalar(cfg.opticScale);

                const isSniper = this.activeWeaponId === 'AX50' && this._isSniperScopeEquipped();
                if (this._redDotAssembly) this._redDotAssembly.visible = !isSniper;
                if (this._sniperScopeAssembly) this._sniperScopeAssembly.visible = isSniper;

                this._syncIronSightsVisibility(wMod, hasOptic);

                this._laserGroup.position.set(cfg.laserPos.x, cfg.laserPos.y, cfg.laserPos.z);
                this._laserGroup.rotation.set(cfg.laserRot.x, cfg.laserRot.y, cfg.laserRot.z);
                this._laserGroup.scale.setScalar(cfg.laserScale);
            } else {
                this._restoreHiddenIronSights();
                if (this._opticGroup.parent) this._opticGroup.parent.remove(this._opticGroup);
                if (this._laserGroup.parent) this._laserGroup.parent.remove(this._laserGroup);
                this._opticGroup.visible = false;
                this._laserGroup.visible = false;
            }

            if (this._laserDotGroup) {
                const worldParent = this.scene || null;
                if (hasLaser && worldParent) {
                    if (this._laserDotGroup.parent !== worldParent) {
                        if (this._laserDotGroup.parent) this._laserDotGroup.parent.remove(this._laserDotGroup);
                        worldParent.add(this._laserDotGroup);
                    }
                } else {
                    this._laserDotGroup.visible = false;
                }
            }
        }

        _updateScopeReticleAndFov(dt) {
            const phase = GameState && typeof GameState.get === 'function'
                ? String(GameState.get('phase', 'lobby')).toLowerCase()
                : 'lobby';
            const inCombat = phase === 'combat';
            const isReloading = this._isReloadingNow();
            const isSniper = inCombat && this.activeWeaponId === 'AX50' && this._isSniperScopeEquipped();
            const showReticleOverlay = Boolean(this.isAiming && isSniper && !isReloading);

            if (this._sniperScopeAssembly && isSniper) {
                this._sniperScopeAssembly.visible = true;
            }

            if (this._scopeOverlayEl) {
                this._scopeOverlayEl.style.display = showReticleOverlay ? 'block' : 'none';
            }

            this._renderOpticalMagnification(showReticleOverlay, dt);

            if (this.camera && typeof this.camera.fov === 'number') {
                if (this._baseFov === null) {
                    this._baseFov = this.camera.fov;
                }
                const cfg = MOUNT_CONFIGS[this.activeWeaponId] || MOUNT_CONFIGS.M4A1;
                const factor = typeof cfg.fovFactor === 'number' ? cfg.fovFactor : 0.82;

                const targetFov = (inCombat && this.isAiming && !isReloading)
                    ? Math.max(48, this._baseFov * factor)
                    : this._baseFov;

                const nextFov = lerp(this.camera.fov, targetFov, clamp(1 - Math.exp(-16 * dt), 0, 1));
                if (Math.abs(nextFov - this.camera.fov) > 0.01) {
                    this.camera.fov = nextFov;
                    if (typeof this.camera.updateProjectionMatrix === 'function') {
                        this.camera.updateProjectionMatrix();
                    }
                }
            }

            if (this._redDotReticleMesh && this._redDotReticleMesh.visible) {
                const nowSec = performance.now() * 0.001;
                const pulse = 1.0 + Math.sin(nowSec * 8.0) * 0.025;
                this._redDotReticleMesh.scale.setScalar(pulse);
                if (this.camera && this.camera.rotation) {
                    this._redDotReticleMesh.position.x = clamp(-this.camera.rotation.y * 0.0035, -0.0035, 0.0035);
                    this._redDotReticleMesh.position.y = this._redDotCenterY + clamp(this.camera.rotation.x * 0.0035, -0.003, 0.003);
                }
            }
        }

        _updatePeq15LaserAndDot() {
            if (!this._laserGroup || !this._laserGroup.visible || !this._laserBeam) {
                if (this._laserDotGroup) this._laserDotGroup.visible = false;
                return;
            }

            this._laserGroup.updateMatrixWorld(true);
            this._laserBeam.getWorldPosition(this._tmpOrigin);

            this._tmpDir.set(0, 0, -1);
            this._laserBeam.parent.localToWorld(this._tmpDir).sub(this._tmpOrigin).normalize();

            let beamLen = 45;
            let hitPoint = null;
            let hitNormal = null;

            if (this.physics && typeof this.physics.raycastCombat === 'function') {
                const res = this.physics.raycastCombat(this._tmpOrigin, this._tmpDir, {
                    maxDistance: 90,
                    checkEnemies: true,
                    checkExplosives: true,
                    checkWorld: true
                });
                if (res && typeof res.distance === 'number' && res.distance > 0) {
                    beamLen = clamp(res.distance, 0.15, 90);
                    if (res.point) {
                        this._tmpHit.set(res.point.x, res.point.y, res.point.z);
                        hitPoint = this._tmpHit;
                    }
                    if (res.normal) {
                        this._tmpNormal.set(res.normal.x, res.normal.y, res.normal.z).normalize();
                        hitNormal = this._tmpNormal;
                    }
                }
            }

            this._laserBeam.scale.set(1, 1, beamLen);
            if (this._laserCoreBeam) {
                this._laserCoreBeam.scale.set(1, 1, beamLen);
            }

            const shimmer = 0.88 + Math.sin(performance.now() * 0.028) * 0.12;
            if (this._laserBeamMat) this._laserBeamMat.opacity = 0.36 * shimmer;
            if (this._laserCoreMat) this._laserCoreMat.opacity = 0.72 * shimmer;

            if (this._laserDotGroup) {
                if (hitPoint) {
                    this._laserDotGroup.visible = true;
                    this._laserDotGroup.position.copy(hitPoint);
                    if (hitNormal) {
                        this._laserDotGroup.position.addScaledVector(hitNormal, 0.004);
                    }

                    const dotScale = clamp(0.75 + beamLen * 0.022, 0.75, 2.4) * shimmer;
                    if (this._laserDotCore) {
                        this._laserDotCore.scale.setScalar(dotScale);
                    }
                    if (this._laserDotFlareSprite) {
                        const flareSize = 0.068 * dotScale;
                        this._laserDotFlareSprite.scale.set(flareSize, flareSize, 1);
                    }
                    if (this._laserDotLight) {
                        this._laserDotLight.intensity = 1.45 * shimmer;
                    }
                } else {
                    this._laserDotGroup.visible = false;
                }
            }
        }

        setWeapon(weaponId) {
            if (!weaponId) return;
            this.activeWeaponId = String(weaponId);
            this._syncAttachmentsFromState();
            this._reparentToActiveWeapon();
        }

        setAttachments(patch) {
            if (!patch) return;
            if (patch.optic !== undefined) this.opticId = String(patch.optic || 'none');
            if (patch.laser !== undefined) this.laserId = String(patch.laser || 'none');
            this._reparentToActiveWeapon();
        }

        setAiming(aiming) {
            this.isAiming = Boolean(aiming);
        }

        _bindEvents() {
            if (!EventBus || !Events) return;

            const fireEventNames = [
                Events.WEAPON_FIRE,
                Events.WEAPON_SHOOT,
                Events.FIRE_WEAPON,
                Events.BALLISTICS_FIRE,
                Events.SHOT_FIRED,
                'weapon:fire',
                'weapon:shoot',
                'fire:weapon'
            ].filter(Boolean);

            for (let i = 0; i < fireEventNames.length; i++) {
                this._unsubscribers.push(
                    EventBus.on(fireEventNames[i], (payload) => {
                        const isHeavy = this.activeWeaponId === 'AX50'
                            || (payload && (payload.weaponId === 'AX50' || payload.id === 'AX50'));
                        this._triggerFireRecoilPulse(isHeavy ? 1.35 : 0.75);
                    })
                );
            }

            if (Events.WEAPON_EQUIP) {
                this._unsubscribers.push(
                    EventBus.on(Events.WEAPON_EQUIP, (payload) => {
                        const wId = payload && (payload.weaponId || payload.id);
                        if (wId) this.setWeapon(wId);
                    })
                );
            }

            if (Events.GUNSMITH_ATTACHMENT_CHANGE) {
                this._unsubscribers.push(
                    EventBus.on(Events.GUNSMITH_ATTACHMENT_CHANGE, (payload) => {
                        if (payload) {
                            this.setAttachments(payload);
                        } else {
                            this._syncAttachmentsFromState();
                            this._reparentToActiveWeapon();
                        }
                    })
                );
            }

            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(
                    EventBus.on(Events.STATE_CHANGED, (payload) => {
                        if (!payload || typeof payload.path !== 'string') return;
                        if (payload.path.indexOf('gunsmith.') === 0 || payload.path === 'phase') {
                            this._syncAttachmentsFromState();
                            this._reparentToActiveWeapon();
                        } else if (payload.path.indexOf('ammo') !== -1 || payload.path.indexOf('recoil') !== -1) {
                            if (this.isAiming && this.activeWeaponId === 'AX50') {
                                this._triggerFireRecoilPulse(1.15);
                            }
                        }
                    })
                );
            }
        }

        update(deltaTime) {
            const dt = clamp(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
            this._reparentToActiveWeapon();
            this._updateScopeReticleAndFov(dt);
            this._updatePeq15LaserAndDot();
        }

        clear() {
            this._restoreHiddenIronSights();

            if (this._opticGroup && this._opticGroup.parent) {
                this._opticGroup.parent.remove(this._opticGroup);
            }
            if (this._laserGroup && this._laserGroup.parent) {
                this._laserGroup.parent.remove(this._laserGroup);
            }
            if (this._laserDotGroup && this._laserDotGroup.parent) {
                this._laserDotGroup.parent.remove(this._laserDotGroup);
            }
            if (this._scopeRenderTarget && typeof this._scopeRenderTarget.dispose === 'function') {
                this._scopeRenderTarget.dispose();
            }

            this._scopeRenderTarget = null;
            this._scopeZoomCamera = null;
            this._opticGroup = null;
            this._redDotAssembly = null;
            this._sniperScopeAssembly = null;
            this._sniperOcularAnchor = null;
            this._redDotReticleMesh = null;
            this._redDotGlassMesh = null;
            this._sniperFrontGlass = null;
            this._sniperRearGlass = null;

            this._laserGroup = null;
            this._laserBeam = null;
            this._laserCoreBeam = null;
            this._laserBeamMat = null;
            this._laserCoreMat = null;
            this._laserDotGroup = null;
            this._laserDotCore = null;
            this._laserDotFlareSprite = null;
            this._laserDotFlareMat = null;
            this._laserDotLight = null;

            for (let i = 0; i < this._geometries.length; i++) {
                if (this._geometries[i] && typeof this._geometries[i].dispose === 'function') {
                    this._geometries[i].dispose();
                }
            }
            this._geometries = [];

            for (let i = 0; i < this._textures.length; i++) {
                if (this._textures[i] && typeof this._textures[i].dispose === 'function') {
                    this._textures[i].dispose();
                }
            }
            this._textures = [];

            for (let i = 0; i < this._materials.length; i++) {
                if (this._materials[i] && typeof this._materials[i].dispose === 'function') {
                    this._materials[i].dispose();
                }
            }
            this._materials = [];
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i++) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.clear();
            if (this._scopeOverlayEl && this._scopeOverlayEl.parentNode) {
                this._scopeOverlayEl.parentNode.removeChild(this._scopeOverlayEl);
            }
            this._scopeOverlayEl = null;
            this._scopeZoomImgEl = null;
            this._scopeWindowBoxEl = null;
            this.initialized = false;
        }
    }

    const opticsLaserInstance = new WeaponOpticsLaser();

    const moduleExport = {
        WeaponOpticsLaserClass: WeaponOpticsLaser,
        instance: opticsLaserInstance
    };

    TacticalWarfare.WeaponOpticsLaser = opticsLaserInstance;
    TacticalWarfare.registerModule('18_weapon_optics_laser', moduleExport);
})(window);
