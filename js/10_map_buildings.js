/**
 * ============================================================================
 * 10_map_buildings.js
 * 多地圖建築與戰場幾何系統：
 *   1. 室內射擊靶場（firing_range）—— 完整保留原有結構、靶道、防彈隔間與碰撞
 *   2. 程式化幾何陣列戰場（procedural_industrial_battlefield / 2000×2000 固定座標系）：
 *      - 視覺風格：低多邊形硬表面寫實（Stylized Hard-Surface Realism）＋ 動態 PBR 貼圖 ＋ 方向光陰影與距離霧效
 *      - 中央區塊（X ∈ [-220, +220]）：貫穿南北的直線型「模組化貨櫃物流樞紐」（InstancedMesh 陣列＋戰術通道＋十字交火點＋可攀爬高架龍門吊狙擊平台）
 *      - 東側區塊（X ∈ [+240, +960]）：基於二維網格陣列生成的「現代階梯式建築群」（底層大廳＋階梯辦公層＋女兒牆天台＋標準樓梯井／矩形房間＋懸空天橋）
 *      - 西側區塊（X ∈ [-960, -240]）：「幾何掩體防線與地下掩體通道」（Heightmap 丘陵地形＋混凝土防撞墩／戰術沙包牆／廢棄油罐＋對稱筆直地下混凝土隧道與地表入口）
 *      - 效能核心：2D 空間雜湊網格（Spatial Hash Grid）＋ 純 JS 軸對齊包圍盒（AABB）與射線檢測（Raycasting）
 *   3. 經典殘破街道戰場（warzone_ruined_street_legacy）—— 完整保留相容資料與建構函式
 * ============================================================================
 */
(function (global) {
    'use strict';

    const TacticalWarfare = global.TacticalWarfare;
    if (!TacticalWarfare) {
        throw new Error('10_map_buildings.js 必須在 01_event_bus_state.js 之後載入');
    }

    const Events = TacticalWarfare.Events || {};
    const EventBus = TacticalWarfare.EventBus;
    const GameState = TacticalWarfare.GameState;

    // ========================================================================
    // 1. 常數與固定座標系定義（保留原有靶場與街道常數 ＋ 新增 2000×2000 戰場座標系）
    // ========================================================================

    const RANGE_DIMENSIONS = Object.freeze({
        halfWidth: 11.5,
        wallHeight: 6.2,
        frontZ: 14.0,
        backZ: -44.0
    });

    const SHOOTING_LANES_X = Object.freeze([-6.6, -2.2, 2.2, 6.6]);

    // 2000 × 2000 固定座標系定義（X ∈ [-1000, +1000], Z ∈ [-1000, +1000]）
    const BATTLEFIELD_BOUNDS = Object.freeze({
        size: 2000,
        halfSize: 1000,
        minX: -1000,
        maxX: 1000,
        minZ: -1000,
        maxZ: 1000,
        spatialCellSize: 50,
        westZone: Object.freeze({ minX: -960, maxX: -240 }),
        centralZone: Object.freeze({ minX: -220, maxX: 220 }),
        eastZone: Object.freeze({ minX: 240, maxX: 960 })
    });

    // 貨櫃規格庫（低多邊形硬表面標準貨櫃尺寸）
    const CONTAINER_SPECS = Object.freeze([
        { id: '20ft_std', width: 2.6, height: 2.7, depth: 6.2 },
        { id: '40ft_std', width: 2.6, height: 2.7, depth: 12.4 },
        { id: '40ft_hc',  width: 2.8, height: 3.1, depth: 12.4 },
        { id: 'wide_eq',  width: 3.4, height: 2.9, depth: 9.2 }
    ]);

    // 冷峻工業戰區貨櫃色票（寫實低飽和工業塗裝）
    const CONTAINER_PALETTE = Object.freeze([
        0x2b4c6b, // 海運深藍
        0x7a3a2a, // 氧化銹紅
        0x434e44, // 軍用橄欖灰
        0x373f47, // 工業鋼鐵灰
        0x826530, // 警示赭黃
        0x2d5659  // 褪色貨運青
    ]);

    // 保留原有現代殘破街道戰場配置表（向後相容）
    const WARZONE_STREET_BUILDINGS = Object.freeze([
        {
            id: 'ruin_west_front_block',
            kind: 'ruined_building',
            x: -13.5,
            z: 14.0,
            width: 8.5,
            height: 6.8,
            depth: 10.5,
            rotationY: 0.04,
            color: 0x4c5157,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_west_mid_wall',
            kind: 'broken_wall',
            x: -11.2,
            z: 0.5,
            width: 2.2,
            height: 3.1,
            depth: 8.4,
            rotationY: -0.05,
            color: 0x565c63,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_west_north_tower',
            kind: 'ruined_building',
            x: -14.5,
            z: -16.5,
            width: 9.2,
            height: 8.2,
            depth: 11.0,
            rotationY: -0.03,
            color: 0x43484e,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_east_front_block',
            kind: 'ruined_building',
            x: 13.5,
            z: 13.0,
            width: 8.5,
            height: 7.4,
            depth: 10.0,
            rotationY: -0.04,
            color: 0x484d53,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_east_mid_bunker',
            kind: 'ruined_building',
            x: 12.6,
            z: -1.5,
            width: 6.8,
            height: 4.3,
            depth: 7.8,
            rotationY: 0.06,
            color: 0x525860,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'ruin_east_north_block',
            kind: 'ruined_building',
            x: 14.2,
            z: -17.5,
            width: 9.0,
            height: 6.5,
            depth: 10.5,
            rotationY: 0.03,
            color: 0x454a50,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'street_barrier_south',
            kind: 'barricade',
            x: -2.6,
            z: 9.5,
            width: 4.2,
            height: 1.25,
            depth: 1.15,
            rotationY: 0.14,
            color: 0x5d636b,
            surfaceType: 'concrete',
            hasRebar: false,
            damagedTop: true
        },
        {
            id: 'street_barrier_center_east',
            kind: 'barricade',
            x: 4.4,
            z: -2.0,
            width: 4.6,
            height: 1.3,
            depth: 1.2,
            rotationY: -0.22,
            color: 0x585e66,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        },
        {
            id: 'street_barrier_center_west',
            kind: 'barricade',
            x: -4.8,
            z: -9.5,
            width: 4.4,
            height: 1.2,
            depth: 1.15,
            rotationY: 0.19,
            color: 0x5b6169,
            surfaceType: 'concrete',
            hasRebar: false,
            damagedTop: true
        },
        {
            id: 'ruin_north_checkpoint',
            kind: 'broken_wall',
            x: 0.0,
            z: -29.5,
            width: 14.5,
            height: 3.6,
            depth: 1.6,
            rotationY: 0,
            color: 0x4b5057,
            surfaceType: 'concrete',
            hasRebar: true,
            damagedTop: true
        }
    ]);

    // ========================================================================
    // 2. 確定性數學與幾何輔助工具（Pure JS 零外部依賴）
    // ========================================================================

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
        const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
        return t * t * (3 - 2 * t);
    }

    // 確定性 2D 雜湊函數（保證每次載入地形、貨櫃陣列與建築佈局完全一致）
    function hash2D(ix, iz, seed) {
        let n = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul((seed || 0) | 0, 1442695041);
        n = (n ^ (n >>> 13)) >>> 0;
        n = Math.imul(n, 1274126177) >>> 0;
        return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
    }

    function computeRotatedAABB(centerX, baseY, centerZ, width, height, depth, rotY, rotX) {
        const cosY = Math.abs(Math.cos(rotY || 0));
        const sinY = Math.abs(Math.sin(rotY || 0));
        const cosX = Math.abs(Math.cos(rotX || 0));
        const sinX = Math.abs(Math.sin(rotX || 0));

        const effDepth = depth * cosX + height * sinX;
        const effHeight = depth * sinX + height * cosX;

        const halfW = width * 0.5;
        const halfD = effDepth * 0.5;

        const extentX = halfW * cosY + halfD * sinY;
        const extentZ = halfW * sinY + halfD * cosY;

        return {
            minX: centerX - extentX,
            maxX: centerX + extentX,
            minY: baseY - 0.08,
            maxY: baseY + effHeight,
            minZ: centerZ - extentZ,
            maxZ: centerZ + extentZ
        };
    }

    // ========================================================================
    // 3. 程式動態生成 PBR 材質貼圖系統（混凝土噪點、生鏽金屬波紋、瀝青路面標線）
    // ========================================================================

    function finalizeCanvasTexture(THREE, canvas, repeatX, repeatY, isSRGB, disposables) {
        const tex = new THREE.CanvasTexture(canvas);
        if (isSRGB && THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX || 1, repeatY || 1);
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        if (disposables) {
            disposables.push(tex);
        }
        return tex;
    }

    /**
     * 生成混凝土噪點 PBR 貼圖組（Albedo + Bump + Roughness）
     */
    function createConcretePBRTextures(THREE, disposables, repeatX, repeatY) {
        if (!THREE || typeof document === 'undefined') return {};
        const size = 256;

        const albedoCanvas = document.createElement('canvas');
        const bumpCanvas = document.createElement('canvas');
        const roughCanvas = document.createElement('canvas');
        albedoCanvas.width = bumpCanvas.width = roughCanvas.width = size;
        albedoCanvas.height = bumpCanvas.height = roughCanvas.height = size;

        const aCtx = albedoCanvas.getContext('2d');
        const bCtx = bumpCanvas.getContext('2d');
        const rCtx = roughCanvas.getContext('2d');
        if (!aCtx || !bCtx || !rCtx) return {};

        aCtx.fillStyle = '#686e75';
        aCtx.fillRect(0, 0, size, size);
        bCtx.fillStyle = '#808080';
        bCtx.fillRect(0, 0, size, size);
        rCtx.fillStyle = '#d8d8d8'; // 高粗糙度基礎
        rCtx.fillRect(0, 0, size, size);

        // 混凝土骨材微粒噪點
        for (let i = 0; i < 2400; i++) {
            const x = (i * 97 + ((i >> 4) * 31)) % size;
            const y = (i * 157 + ((i >> 3) * 19)) % size;
            const r = (i % 3) + 1;
            const dark = i % 3 === 0;
            aCtx.fillStyle = dark ? 'rgba(32, 35, 39, 0.25)' : 'rgba(155, 162, 170, 0.16)';
            aCtx.fillRect(x, y, r, r);

            bCtx.fillStyle = dark ? 'rgba(92, 92, 92, 0.35)' : 'rgba(168, 168, 168, 0.28)';
            bCtx.fillRect(x, y, r, r);

            rCtx.fillStyle = dark ? 'rgba(245, 245, 245, 0.28)' : 'rgba(195, 195, 195, 0.22)';
            rCtx.fillRect(x, y, r, r);
        }

        // 預鑄混凝土模板接縫與螺栓孔
        aCtx.strokeStyle = 'rgba(28, 31, 35, 0.45)';
        aCtx.lineWidth = 2;
        bCtx.strokeStyle = 'rgba(55, 55, 55, 0.65)';
        bCtx.lineWidth = 2;
        for (let g = 0; g <= 4; g++) {
            const p = (g / 4) * size;
            aCtx.beginPath(); aCtx.moveTo(p, 0); aCtx.lineTo(p, size); aCtx.stroke();
            aCtx.beginPath(); aCtx.moveTo(0, p); aCtx.lineTo(size, p); aCtx.stroke();
            bCtx.beginPath(); bCtx.moveTo(p, 0); bCtx.lineTo(p, size); bCtx.stroke();
            bCtx.beginPath(); bCtx.moveTo(0, p); bCtx.lineTo(size, p); bCtx.stroke();
        }

        // 細微風化裂紋
        aCtx.strokeStyle = 'rgba(25, 27, 30, 0.38)';
        aCtx.lineWidth = 1.5;
        for (let c = 0; c < 10; c++) {
            let cx = (c * 53 + 17) % size;
            let cy = (c * 79 + 23) % size;
            aCtx.beginPath();
            aCtx.moveTo(cx, cy);
            for (let s = 0; s < 5; s++) {
                cx += (((c + s) * 23) % 24) - 12;
                cy += (((c * 3 + s) * 19) % 22) - 8;
                aCtx.lineTo(cx, cy);
            }
            aCtx.stroke();
        }

        const rx = repeatX || 2;
        const ry = repeatY || 2;
        return {
            map: finalizeCanvasTexture(THREE, albedoCanvas, rx, ry, true, disposables),
            bumpMap: finalizeCanvasTexture(THREE, bumpCanvas, rx, ry, false, disposables),
            roughnessMap: finalizeCanvasTexture(THREE, roughCanvas, rx, ry, false, disposables)
        };
    }

    /**
     * 生成生鏽金屬波紋 PBR 貼圖組（貨櫃波浪鋼板＋銹蝕條紋＋凹凸高度）
     */
    function createCorrugatedRustMetalPBRTextures(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return {};
        const size = 256;

        const albedoCanvas = document.createElement('canvas');
        const bumpCanvas = document.createElement('canvas');
        const roughCanvas = document.createElement('canvas');
        albedoCanvas.width = bumpCanvas.width = roughCanvas.width = size;
        albedoCanvas.height = bumpCanvas.height = roughCanvas.height = size;

        const aCtx = albedoCanvas.getContext('2d');
        const bCtx = bumpCanvas.getContext('2d');
        const rCtx = roughCanvas.getContext('2d');
        if (!aCtx || !bCtx || !rCtx) return {};

        // 垂直波紋鋼板波形繪製（保留中性偏亮基底以便 InstancedMesh.setColorAt 混色）
        const ribs = 16;
        const ribW = size / ribs;
        for (let x = 0; x < size; x++) {
            const phase = ((x % ribW) / ribW) * Math.PI * 2;
            const wave = Math.sin(phase); // -1 .. +1
            const shade = Math.round(192 + wave * 42);
            const bumpVal = Math.round(128 + wave * 96);
            const roughVal = Math.round(128 - wave * 24);

            aCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
            aCtx.fillRect(x, 0, 1, size);

            bCtx.fillStyle = `rgb(${bumpVal},${bumpVal},${bumpVal})`;
            bCtx.fillRect(x, 0, 1, size);

            rCtx.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
            rCtx.fillRect(x, 0, 1, size);
        }

        // 頂部與底部加強鋼樑框線
        aCtx.fillStyle = 'rgba(30, 34, 38, 0.45)';
        aCtx.fillRect(0, 0, size, 12);
        aCtx.fillRect(0, size - 12, size, 12);
        bCtx.fillStyle = '#e0e0e0';
        bCtx.fillRect(0, 0, size, 12);
        bCtx.fillRect(0, size - 12, size, 12);

        // 生鏽斑駁與氧化流痕（使金屬表面具高粗糙度變化）
        for (let i = 0; i < 420; i++) {
            const rx = (i * 67 + 13) % size;
            const ry = (i * 113 + 29) % size;
            const rw = 2 + (i % 5);
            const rh = 6 + (i % 18);
            aCtx.fillStyle = i % 2 === 0 ? 'rgba(110, 56, 32, 0.34)' : 'rgba(65, 42, 30, 0.28)';
            aCtx.fillRect(rx, ry, rw, rh);

            // 生鏽區域粗糙度顯著提高
            rCtx.fillStyle = 'rgba(242, 242, 242, 0.65)';
            rCtx.fillRect(rx, ry, rw, rh);
        }

        return {
            map: finalizeCanvasTexture(THREE, albedoCanvas, 2, 1, true, disposables),
            bumpMap: finalizeCanvasTexture(THREE, bumpCanvas, 2, 1, false, disposables),
            roughnessMap: finalizeCanvasTexture(THREE, roughCanvas, 2, 1, false, disposables)
        };
    }

    /**
     * 生成瀝青路面標線 PBR 貼圖組（顆粒瀝青＋黃色雙虛線＋白色車道邊線）
     */
    function createAsphaltRoadPBRTextures(THREE, disposables, repeatX, repeatY) {
        if (!THREE || typeof document === 'undefined') return {};
        const size = 256;

        const albedoCanvas = document.createElement('canvas');
        const bumpCanvas = document.createElement('canvas');
        const roughCanvas = document.createElement('canvas');
        albedoCanvas.width = bumpCanvas.width = roughCanvas.width = size;
        albedoCanvas.height = bumpCanvas.height = roughCanvas.height = size;

        const aCtx = albedoCanvas.getContext('2d');
        const bCtx = bumpCanvas.getContext('2d');
        const rCtx = roughCanvas.getContext('2d');
        if (!aCtx || !bCtx || !rCtx) return {};

        aCtx.fillStyle = '#25292e';
        aCtx.fillRect(0, 0, size, size);
        bCtx.fillStyle = '#7c7c7c';
        bCtx.fillRect(0, 0, size, size);
        rCtx.fillStyle = '#dedede';
        rCtx.fillRect(0, 0, size, size);

        // 瀝青碎石顆粒噪點
        for (let i = 0; i < 3200; i++) {
            const x = (i * 83 + ((i >> 5) * 29)) % size;
            const y = (i * 139 + ((i >> 4) * 41)) % size;
            const bright = i % 4 === 0;
            aCtx.fillStyle = bright ? 'rgba(92, 98, 106, 0.28)' : 'rgba(14, 16, 19, 0.34)';
            aCtx.fillRect(x, y, 2, 2);

            bCtx.fillStyle = bright ? 'rgba(165, 165, 165, 0.35)' : 'rgba(90, 90, 90, 0.35)';
            bCtx.fillRect(x, y, 2, 2);
        }

        // 兩側白色戰術邊線
        aCtx.fillStyle = 'rgba(218, 222, 226, 0.78)';
        aCtx.fillRect(14, 0, 5, size);
        aCtx.fillRect(size - 19, 0, 5, size);

        // 中央雙黃虛線標線
        aCtx.fillStyle = 'rgba(214, 168, 52, 0.85)';
        for (let y = 12; y < size; y += 64) {
            aCtx.fillRect(size * 0.5 - 6, y, 4, 36);
            aCtx.fillRect(size * 0.5 + 2, y, 4, 36);
        }

        // 胎痕磨耗微光澤（降低粗糙度）
        rCtx.fillStyle = 'rgba(155, 155, 155, 0.42)';
        rCtx.fillRect(58, 0, 26, size);
        rCtx.fillRect(size - 84, 0, 26, size);

        const rx = repeatX || 1;
        const ry = repeatY || 48;
        return {
            map: finalizeCanvasTexture(THREE, albedoCanvas, rx, ry, true, disposables),
            bumpMap: finalizeCanvasTexture(THREE, bumpCanvas, rx, ry, false, disposables),
            roughnessMap: finalizeCanvasTexture(THREE, roughCanvas, rx, ry, false, disposables)
        };
    }

    /**
     * 生成現代階梯式建築立面貼圖（硬表面混凝土框架＋深色戰術玻璃窗格）
     */
    function createSteppedBuildingFacadeTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        // 混凝土外牆底色
        ctx.fillStyle = '#5c636b';
        ctx.fillRect(0, 0, size, size);

        // 水平樓層線梁
        ctx.fillStyle = '#434950';
        ctx.fillRect(0, 0, size, 24);
        ctx.fillRect(0, size - 20, size, 20);

        // 矩形工業窗格陣列
        const cols = 4;
        const padX = 12;
        const winW = (size - padX * (cols + 1)) / cols;
        const winY = 44;
        const winH = size - 88;

        for (let c = 0; c < cols; c++) {
            const wx = padX + c * (winW + padX);
            // 窗框陰影
            ctx.fillStyle = '#252a30';
            ctx.fillRect(wx - 3, winY - 3, winW + 6, winH + 6);
            // 深色反光玻璃
            const grad = ctx.createLinearGradient(wx, winY, wx + winW, winY + winH);
            grad.addColorStop(0, '#1c2630');
            grad.addColorStop(0.5, '#283644');
            grad.addColorStop(1, '#141b22');
            ctx.fillStyle = grad;
            ctx.fillRect(wx, winY, winW, winH);
        }

        return finalizeCanvasTexture(THREE, canvas, 3, 1, true, disposables);
    }

    // 保留原有室內靶場與街道貼圖生成函數（100% 相容）
    function createAcousticFoamTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        const cells = 8;
        const step = size / cells;
        for (let gy = 0; gy < cells; gy++) {
            for (let gx = 0; gx < cells; gx++) {
                const x0 = gx * step;
                const y0 = gy * step;
                const grad = ctx.createRadialGradient(
                    x0 + step * 0.5,
                    y0 + step * 0.5,
                    step * 0.04,
                    x0 + step * 0.5,
                    y0 + step * 0.5,
                    step * 0.52
                );
                grad.addColorStop(0, '#5a6068');
                grad.addColorStop(0.55, '#35393f');
                grad.addColorStop(1, '#181a1d');
                ctx.fillStyle = grad;
                ctx.fillRect(x0, y0, step, step);
            }
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(14, 3);
        disposables.push(tex);
        return tex;
    }

    function createIndustrialWallTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#22262b';
        ctx.fillRect(0, 0, size, size);

        ctx.strokeStyle = '#14171a';
        ctx.lineWidth = 3;
        for (let i = 0; i <= 4; i++) {
            const p = (i / 4) * size;
            ctx.beginPath();
            ctx.moveTo(p, 0);
            ctx.lineTo(p, size);
            ctx.stroke();

            ctx.beginPath();
            ctx.moveTo(0, p);
            ctx.lineTo(size, p);
            ctx.stroke();
        }

        for (let i = 0; i < 650; i++) {
            const rx = ((i * 73) % 256);
            const ry = ((i * 137) % 256);
            ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.16)';
            ctx.fillRect(rx, ry, 2, 1);
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(8, 2);
        disposables.push(tex);
        return tex;
    }

    function createRuinedConcreteTexture(THREE, disposables) {
        if (!THREE || typeof document === 'undefined') return null;
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;

        ctx.fillStyle = '#5c6168';
        ctx.fillRect(0, 0, size, size);

        for (let i = 0; i < 950; i++) {
            const x = (i * 89) % size;
            const y = (i * 151) % size;
            const r = (i % 4) + 1;
            ctx.fillStyle = i % 3 === 0 ? 'rgba(22,24,27,0.28)' : 'rgba(130,136,144,0.12)';
            ctx.fillRect(x, y, r, r);
        }

        ctx.strokeStyle = 'rgba(25,27,30,0.55)';
        ctx.lineWidth = 2;
        for (let c = 0; c < 14; c++) {
            let cx = (c * 41 + 19) % size;
            let cy = (c * 67 + 11) % size;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            for (let s = 0; s < 5; s++) {
                cx += (((c + s) * 19) % 26) - 13;
                cy += (((c * 3 + s) * 17) % 24) - 8;
                ctx.lineTo(cx, cy);
            }
            ctx.stroke();
        }

        const tex = new THREE.CanvasTexture(canvas);
        if (THREE.SRGBColorSpace) {
            tex.colorSpace = THREE.SRGBColorSpace;
        }
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(3, 3);
        disposables.push(tex);
        return tex;
    }

    // ========================================================================
    // 4. 西側區塊高度圖（Heightmap）與地下隧道地形生成器
    // ========================================================================

    class WestHillHeightmap {
        constructor() {
            this.minX = -1000;
            this.maxX = -215;
            this.minZ = -1000;
            this.maxZ = 1000;
            this.cols = 158; // 5 單位解析度
            this.rows = 401; // 5 單位解析度
            this.stepX = (this.maxX - this.minX) / (this.cols - 1);
            this.stepZ = (this.maxZ - this.minZ) / (this.rows - 1);
            this.heights = new Float32Array(this.cols * this.rows);

            // 對稱地下隧道規格（3 條東西向隧道 ＋ 1 條南北向主幹隧道）
            this.tunnelZLines = [-480, 0, 480];
            this.tunnelSpineX = -520;
            this.portalEastX = -286;
            this.portalWestX = -754;
            this.tunnelFloorY = -5.6;
            this.tunnelCeilingY = -1.2;

            this._bake();
        }

        _computeRawElevation(x, z) {
            if (x >= -222) return 0;

            // 從中央物流樞紐邊界（X = -222）向西平滑隆起
            const edgeBlend = smoothstep(-222, -275, x);

            // 多頻率確定性幾何丘陵函數（低多邊形硬表面戰術高地）
            const ridge1 = Math.sin(x * 0.014 + 0.4) * Math.cos(z * 0.011) * 5.2;
            const ridge2 = Math.sin(x * 0.031 - z * 0.022) * 2.8;
            const ridge3 = Math.cos(x * 0.0065 + z * 0.0075) * 4.4;
            let h = (5.8 + ridge1 + ridge2 + ridge3) * edgeBlend;
            if (h < 0) h = 0;

            // 地下隧道地表入口斜坡區：削平地表並留出入口通道（避免地形遮擋隧道口）
            for (let i = 0; i < this.tunnelZLines.length; i++) {
                const tz = this.tunnelZLines[i];
                const dz = Math.abs(z - tz);

                // 東側入口（X = -286 朝東開啟斜坡至 X = -268）
                if (dz < 11.5 && x >= -294 && x <= -262) {
                    const rampBlend = smoothstep(7.5, 11.5, dz);
                    h *= rampBlend;
                }
                // 西側入口（X = -754 朝西開啟斜坡至 X = -772）
                if (dz < 11.5 && x >= -778 && x <= -746) {
                    const rampBlend = smoothstep(7.5, 11.5, dz);
                    h *= rampBlend;
                }

                // 隧道上方山脊加厚，確保隧道天花板（y = -1.2）完全位於地表之下
                if (dz < 18 && x < -296 && x > -744) {
                    const overBridge = (1 - smoothstep(8, 18, dz)) * 4.2;
                    h = Math.max(h, 3.2 + overBridge);
                }
            }

            // 南北主幹地下隧道（X = -520, Z ∈ [-540, +540]）上方維持穩定山脊高度
            const dxSpine = Math.abs(x - this.tunnelSpineX);
            if (dxSpine < 18 && Math.abs(z) < 545) {
                const spineCover = (1 - smoothstep(8, 18, dxSpine)) * 3.8;
                h = Math.max(h, 3.0 + spineCover);
            }

            return clamp(h, 0, 16.0);
        }

        _bake() {
            for (let r = 0; r < this.rows; r++) {
                const z = this.minZ + r * this.stepZ;
                for (let c = 0; c < this.cols; c++) {
                    const x = this.minX + c * this.stepX;
                    this.heights[r * this.cols + c] = this._computeRawElevation(x, z);
                }
            }
        }

        sampleHeight(x, z) {
            if (x < this.minX || x > this.maxX || z < this.minZ || z > this.maxZ) {
                return 0;
            }
            const fx = (x - this.minX) / this.stepX;
            const fz = (z - this.minZ) / this.stepZ;
            const c0 = clamp(Math.floor(fx), 0, this.cols - 2);
            const r0 = clamp(Math.floor(fz), 0, this.rows - 2);
            const tx = fx - c0;
            const tz = fz - r0;

            const idx00 = r0 * this.cols + c0;
            const h00 = this.heights[idx00];
            const h10 = this.heights[idx00 + 1];
            const h01 = this.heights[idx00 + this.cols];
            const h11 = this.heights[idx00 + this.cols + 1];

            return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), tz);
        }
    }

    // ========================================================================
    // 5. 2D 空間雜湊網格（Spatial Hash Grid）與純 JS 射線檢測（Raycasting）
    // ========================================================================

    class SpatialColliderGrid {
        constructor(minX, minZ, maxX, maxZ, cellSize) {
            this.minX = minX;
            this.minZ = minZ;
            this.maxX = maxX;
            this.maxZ = maxZ;
            this.cellSize = cellSize || 50;
            this.cols = Math.ceil((maxX - minX) / this.cellSize);
            this.rows = Math.ceil((maxZ - minZ) / this.cellSize);
            this.cells = new Array(this.cols * this.rows);
            this.allColliders = [];
            this._queryStamp = 1;
        }

        clear() {
            for (let i = 0; i < this.cells.length; i++) {
                this.cells[i] = null;
            }
            this.allColliders = [];
            this._queryStamp = 1;
        }

        _toCol(x) {
            return clamp(Math.floor((x - this.minX) / this.cellSize), 0, this.cols - 1);
        }

        _toRow(z) {
            return clamp(Math.floor((z - this.minZ) / this.cellSize), 0, this.rows - 1);
        }

        insert(entry) {
            if (!entry || !entry.aabb) return;
            entry._stamp = 0;
            this.allColliders.push(entry);

            const c0 = this._toCol(entry.aabb.minX);
            const c1 = this._toCol(entry.aabb.maxX);
            const r0 = this._toRow(entry.aabb.minZ);
            const r1 = this._toRow(entry.aabb.maxZ);

            for (let r = r0; r <= r1; r++) {
                const rowOffset = r * this.cols;
                for (let c = c0; c <= c1; c++) {
                    const idx = rowOffset + c;
                    if (!this.cells[idx]) {
                        this.cells[idx] = [];
                    }
                    this.cells[idx].push(entry);
                }
            }
        }

        queryAABB(minX, minZ, maxX, maxZ) {
            const stamp = ++this._queryStamp;
            const results = [];
            const c0 = this._toCol(minX);
            const c1 = this._toCol(maxX);
            const r0 = this._toRow(minZ);
            const r1 = this._toRow(maxZ);

            for (let r = r0; r <= r1; r++) {
                const rowOffset = r * this.cols;
                for (let c = c0; c <= c1; c++) {
                    const bucket = this.cells[rowOffset + c];
                    if (!bucket) continue;
                    for (let i = 0; i < bucket.length; i++) {
                        const item = bucket[i];
                        if (item._stamp === stamp) continue;
                        item._stamp = stamp;
                        const b = item.aabb;
                        if (b.maxX >= minX && b.minX <= maxX && b.maxZ >= minZ && b.minZ <= maxZ) {
                            results.push(item);
                        }
                    }
                }
            }
            return results;
        }

        /**
         * 純 JS 3D Slab 射線檢測（結合空間網格過濾，微秒級效能）
         */
        raycast(origin, direction, maxDistance) {
            const ox = origin.x;
            const oy = origin.y;
            const oz = origin.z;
            const dx = direction.x;
            const dy = direction.y;
            const dz = direction.z;
            const maxDist = maxDistance > 0 ? maxDistance : 1000;

            const endX = ox + dx * maxDist;
            const endZ = oz + dz * maxDist;
            const candidates = this.queryAABB(
                Math.min(ox, endX) - 1,
                Math.min(oz, endZ) - 1,
                Math.max(ox, endX) + 1,
                Math.max(oz, endZ) + 1
            );

            const invDx = Math.abs(dx) > 1e-8 ? 1 / dx : (dx >= 0 ? 1e8 : -1e8);
            const invDy = Math.abs(dy) > 1e-8 ? 1 / dy : (dy >= 0 ? 1e8 : -1e8);
            const invDz = Math.abs(dz) > 1e-8 ? 1 / dz : (dz >= 0 ? 1e8 : -1e8);

            let bestT = maxDist;
            let bestHit = null;

            for (let i = 0; i < candidates.length; i++) {
                const item = candidates[i];
                if (!item.blocksBullets) continue;
                const box = item.aabb;

                const t1 = (box.minX - ox) * invDx;
                const t2 = (box.maxX - ox) * invDx;
                const t3 = (box.minY - oy) * invDy;
                const t4 = (box.maxY - oy) * invDy;
                const t5 = (box.minZ - oz) * invDz;
                const t6 = (box.maxZ - oz) * invDz;

                const tmin = Math.max(Math.min(t1, t2), Math.min(t3, t4), Math.min(t5, t6));
                const tmax = Math.min(Math.max(t1, t2), Math.max(t3, t4), Math.max(t5, t6));

                if (tmax < 0 || tmin > tmax || tmin < 0 || tmin >= bestT) {
                    continue;
                }

                bestT = tmin;
                let nx = 0, ny = 0, nz = 0;
                if (tmin === t1) nx = -1;
                else if (tmin === t2) nx = 1;
                else if (tmin === t3) ny = -1;
                else if (tmin === t4) ny = 1;
                else if (tmin === t5) nz = -1;
                else if (tmin === t6) nz = 1;

                bestHit = {
                    hit: true,
                    distance: tmin,
                    point: {
                        x: ox + dx * tmin,
                        y: oy + dy * tmin,
                        z: oz + dz * tmin
                    },
                    normal: { x: nx, y: ny, z: nz },
                    buildingId: item.id,
                    kind: item.kind,
                    surfaceType: item.surfaceType || 'concrete'
                };
            }

            return bestHit;
        }
    }

    // ========================================================================
    // 6. MapBuildings 核心類別
    // ========================================================================

    class MapBuildings {
        constructor() {
            this.initialized = false;
            this.scene = null;
            this.physics = null;
            this.terrain = null;
            this.textureFactory = null;
            this.currentMapId = 'procedural_industrial_battlefield';

            this.rootGroup = null;
            this.buildings = [];
            this.registeredColliderIds = [];
            this._disposables = [];
            this._unsubscribers = [];

            // 2000×2000 戰場專用子系統
            this.westHeightmap = new WestHillHeightmap();
            this.spatialGrid = new SpatialColliderGrid(
                BATTLEFIELD_BOUNDS.minX - 50,
                BATTLEFIELD_BOUNDS.minZ - 50,
                BATTLEFIELD_BOUNDS.maxX + 50,
                BATTLEFIELD_BOUNDS.maxZ + 50,
                BATTLEFIELD_BOUNDS.spatialCellSize
            );
            this._savedSceneFog = undefined;
            this._hasAppliedFog = false;
        }

        _resolveMapId(optsMapId) {
            if (optsMapId && typeof optsMapId === 'string') {
                return optsMapId;
            }
            if (GameState && typeof GameState.get === 'function') {
                const isRange = Boolean(GameState.get('match.isFiringRange', false));
                const stateMap = GameState.get('world.mapId', null);
                if (isRange || stateMap === 'firing_range') {
                    return 'firing_range';
                }
                if (stateMap && typeof stateMap === 'string') {
                    return stateMap;
                }
            }
            return 'procedural_industrial_battlefield';
        }

        init(options) {
            const THREE = global.THREE;
            if (!THREE) {
                throw new Error('10_map_buildings.js 需要 THREE 全域物件');
            }

            const opts = options || {};
            this.scene = opts.scene || (TacticalWarfare.RendererCore && TacticalWarfare.RendererCore.getScene()) || null;
            this.physics = opts.physics || TacticalWarfare.PhysicsCollision || null;
            this.terrain = opts.terrain || TacticalWarfare.MapTerrainGround || null;
            this.textureFactory = opts.textureFactory || TacticalWarfare.PBRTextureFactory || null;
            this.currentMapId = this._resolveMapId(opts.mapId);

            if (!this.scene) {
                throw new Error('10_map_buildings.js 找不到有效的 Three.js Scene');
            }

            this._buildCurrentMap();

            if (!this.initialized) {
                this._bindEvents();
                this.initialized = true;
            }

            return this;
        }

        setMap(mapId) {
            const nextId = this._resolveMapId(mapId);
            if (!this.scene) return this;
            this.currentMapId = nextId;
            this._buildCurrentMap();
            return this;
        }

        _buildCurrentMap() {
            const THREE = global.THREE;
            this.clear();

            this.rootGroup = new THREE.Group();
            if (this.currentMapId === 'firing_range') {
                this.rootGroup.name = 'IndoorShootingRangeBuildings';
                this.scene.add(this.rootGroup);
                this._buildIndoorRangeStructure();
            } else if (this.currentMapId === 'warzone_ruined_street_legacy') {
                this.rootGroup.name = 'WarzoneRuinedStreetBuildings';
                this.scene.add(this.rootGroup);
                this._buildWarzoneRuinedStreet();
            } else {
                // 預設主戰場（涵蓋 'procedural_industrial_battlefield' 與 'warzone_ruined_street'）
                this.rootGroup.name = 'ProceduralGeometricArrayBattlefield_2000x2000';
                this.scene.add(this.rootGroup);
                this._buildProceduralIndustrialBattlefield();
            }

            this._registerColliders();
        }

        _bindEvents() {
            if (!EventBus) return;

            if (Events.GAME_RESET) {
                this._unsubscribers.push(
                    EventBus.on(Events.GAME_RESET, () => {
                        this.setMap(this._resolveMapId(null));
                    })
                );
            }

            if (Events.STATE_CHANGED) {
                this._unsubscribers.push(
                    EventBus.on(Events.STATE_CHANGED, (payload) => {
                        if (!payload) return;
                        if (payload.path === 'world.mapId' || payload.path === 'match.isFiringRange') {
                            const nextId = this._resolveMapId(null);
                            if (nextId !== this.currentMapId) {
                                this.setMap(nextId);
                            }
                        }
                    })
                );
            }
        }

        _getGroundHeight(x, z) {
            if (this.currentMapId !== 'firing_range' && this.currentMapId !== 'warzone_ruined_street_legacy') {
                if (x <= -215 && x >= -1000 && z >= -1000 && z <= 1000) {
                    return this.westHeightmap.sampleHeight(x, z);
                }
            }
            if (this.terrain && typeof this.terrain.getHeightAt === 'function') {
                return this.terrain.getHeightAt(x, z);
            }
            if (this.physics && typeof this.physics.getGroundHeightAt === 'function') {
                return this.physics.getGroundHeightAt(x, z, 0);
            }
            return 0;
        }

        /**
         * 外部查詢任意 (x, z) 地表高程（供物理系統、AI 尋路與玩家控制器精準貼地）
         */
        getHeightAt(x, z) {
            return this._getGroundHeight(x, z);
        }

        /**
         * 查詢含建築樓板、貨櫃頂、天橋、龍門吊狙擊平台、階梯斜坡與地下隧道的可行走表面高度
         */
        getWalkableSurfaceHeightAt(x, z, currentY) {
            const baseGroundY = this._getGroundHeight(x, z);
            const refY = typeof currentY === 'number' ? currentY : baseGroundY;
            let bestY = baseGroundY;

            // 若玩家位於地下隧道高度區間（y < -1.0），優先以地下隧道地板高度為基準
            if (refY < -1.0 && x < -265 && x > -780) {
                bestY = this.westHeightmap.tunnelFloorY;
            }

            const nearby = this.spatialGrid.queryAABB(x - 0.5, z - 0.5, x + 0.5, z + 0.5);
            for (let i = 0; i < nearby.length; i++) {
                const item = nearby[i];
                if (!item.blocksMovement) continue;
                const b = item.aabb;
                if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;

                let surfaceY = b.maxY;
                if (item.ramp) {
                    const r = item.ramp;
                    const t = r.axis === 'x'
                        ? clamp((x - r.minCoord) / (r.maxCoord - r.minCoord), 0, 1)
                        : clamp((z - r.minCoord) / (r.maxCoord - r.minCoord), 0, 1);
                    surfaceY = lerp(r.startY, r.endY, t);
                }

                // 僅採納位於腳下或可跨步高度（+0.65m）以內的支撐面
                if (surfaceY <= refY + 0.65 && surfaceY > bestY) {
                    bestY = surfaceY;
                }
            }

            return bestY;
        }

        /**
         * 僅註冊純邏輯 AABB 碰撞盒（用於 InstancedMesh 批量渲染物件，避免重複建立 Mesh）
         */
        _registerLogicalCollider(cfg) {
            const x = cfg.x || 0;
            const z = cfg.z || 0;
            const width = cfg.width || 1;
            const height = cfg.height || 1;
            const depth = cfg.depth || 1;
            const rotY = cfg.rotY || 0;
            const rotX = cfg.rotX || 0;
            const baseY = cfg.baseY !== undefined ? cfg.baseY : (this._getGroundHeight(x, z) + (cfg.yOffset || 0));

            const aabb = cfg.aabb || computeRotatedAABB(x, baseY, z, width, height, depth, rotY, rotX);
            const entry = {
                id: cfg.id || ('col_' + this.buildings.length),
                kind: cfg.kind || 'structure',
                position: { x: x, y: baseY, z: z },
                height: height,
                surfaceType: cfg.surfaceType || 'concrete',
                blocksMovement: cfg.blocksMovement !== undefined ? Boolean(cfg.blocksMovement) : true,
                blocksBullets: cfg.blocksBullets !== undefined ? Boolean(cfg.blocksBullets) : true,
                aabb: aabb,
                ramp: cfg.ramp || null,
                group: cfg.group || null
            };

            this.buildings.push(entry);
            if (entry.blocksMovement || entry.blocksBullets) {
                this.spatialGrid.insert(entry);
            }
            return entry;
        }

        _addStructuralBox(opts) {
            const THREE = global.THREE;
            const cfg = opts || {};
            const x = cfg.x || 0;
            const z = cfg.z || 0;
            const width = cfg.width || 1;
            const height = cfg.height || 1;
            const depth = cfg.depth || 1;
            const rotX = cfg.rotX || 0;
            const rotY = cfg.rotY || 0;
            const yOffset = cfg.yOffset || 0;
            const blocksMovement = cfg.blocksMovement !== undefined ? Boolean(cfg.blocksMovement) : true;
            const blocksBullets = cfg.blocksBullets !== undefined ? Boolean(cfg.blocksBullets) : true;

            const groundY = cfg.useAbsoluteY ? 0 : this._getGroundHeight(x, z);
            const baseY = groundY + yOffset;

            const geo = new THREE.BoxGeometry(width, height, depth);
            this._disposables.push(geo);

            const mesh = new THREE.Mesh(geo, cfg.material);
            mesh.name = cfg.id || 'RangePart';
            mesh.position.set(x, baseY + height * 0.5, z);
            mesh.rotation.set(rotX, rotY, 0);
            mesh.castShadow = cfg.castShadow !== undefined ? Boolean(cfg.castShadow) : true;
            mesh.receiveShadow = cfg.receiveShadow !== undefined ? Boolean(cfg.receiveShadow) : true;
            this.rootGroup.add(mesh);

            const aabb = computeRotatedAABB(x, baseY, z, width, height, depth, rotY, rotX);

            const entry = {
                id: cfg.id || ('part_' + this.buildings.length),
                kind: cfg.kind || 'structure',
                position: { x: x, y: baseY, z: z },
                height: height,
                surfaceType: cfg.surfaceType || 'steel',
                blocksMovement: blocksMovement,
                blocksBullets: blocksBullets,
                aabb: aabb,
                ramp: cfg.ramp || null,
                group: mesh
            };

            this.buildings.push(entry);
            if (blocksMovement || blocksBullets) {
                this.spatialGrid.insert(entry);
            }

            return mesh;
        }

        /**
         * 建立可順暢步行的分段階梯／斜坡（兼容 AABB Step-Up 與連續斜率查詢）
         */
        _addWalkableRampStairs(cfg) {
            const THREE = global.THREE;
            const steps = Math.max(4, cfg.steps || 12);
            const startX = cfg.startX;
            const endX = cfg.endX;
            const startZ = cfg.startZ;
            const endZ = cfg.endZ;
            const startY = cfg.startY;
            const endY = cfg.endY;
            const width = cfg.width || 2.8;
            const alongX = Math.abs(endX - startX) >= Math.abs(endZ - startZ);

            const totalSpan = alongX ? Math.abs(endX - startX) : Math.abs(endZ - startZ);
            const stepLen = (totalSpan / steps) + 0.08;
            const totalRise = endY - startY;

            for (let s = 0; s < steps; s++) {
                const t0 = s / steps;
                const t1 = (s + 1) / steps;
                const tMid = (t0 + t1) * 0.5;
                const cx = lerp(startX, endX, tMid);
                const cz = lerp(startZ, endZ, tMid);
                const topY = lerp(startY, endY, t1);
                const slabThick = Math.max(0.38, Math.abs(totalRise / steps) + 0.24);
                const baseY = topY - slabThick;

                this._addStructuralBox({
                    id: (cfg.id || 'ramp') + '_step_' + s,
                    kind: 'ramp_step',
                    x: cx,
                    z: cz,
                    width: alongX ? stepLen : width,
                    height: slabThick,
                    depth: alongX ? width : stepLen,
                    yOffset: baseY,
                    useAbsoluteY: true,
                    material: cfg.material,
                    surfaceType: cfg.surfaceType || 'steel',
                    blocksMovement: true,
                    blocksBullets: true,
                    ramp: {
                        axis: alongX ? 'x' : 'z',
                        minCoord: alongX ? Math.min(startX, endX) : Math.min(startZ, endZ),
                        maxCoord: alongX ? Math.max(startX, endX) : Math.max(startZ, endZ),
                        startY: alongX ? (startX < endX ? startY : endY) : (startZ < endZ ? startY : endY),
                        endY: alongX ? (startX < endX ? endY : startY) : (startZ < endZ ? endY : startY)
                    }
                });
            }
        }

        // ====================================================================
        // 7. 2000 × 2000 程式化幾何陣列戰場建構器
        // ====================================================================

        _setupBattlefieldAtmosphere() {
            const THREE = global.THREE;
            if (!this.scene) return;

            // 儲存原有霧效並套用冷峻現代工業戰區距離霧效
            if (!this._hasAppliedFog) {
                this._savedSceneFog = this.scene.fog;
                this._hasAppliedFog = true;
            }
            this.scene.fog = new THREE.FogExp2(0x1e262f, 0.00145);

            // 檢查場景中是否已有方向光，若無則建立冷峻工業方向光與陰影；若有則優化其陰影範圍
            let existingDirLight = null;
            this.scene.traverse((obj) => {
                if (obj && obj.isDirectionalLight && !obj.userData.isBattlefieldLight) {
                    existingDirLight = obj;
                }
            });

            if (existingDirLight) {
                existingDirLight.color.setHex(0xdce6f2);
                existingDirLight.intensity = Math.max(existingDirLight.intensity || 1.2, 1.45);
                existingDirLight.castShadow = true;
                if (existingDirLight.shadow && existingDirLight.shadow.camera) {
                    const sc = existingDirLight.shadow.camera;
                    sc.left = -180;
                    sc.right = 180;
                    sc.top = 180;
                    sc.bottom = -180;
                    sc.near = 1;
                    sc.far = 650;
                    sc.updateProjectionMatrix();
                }
            } else {
                const dirLight = new THREE.DirectionalLight(0xdbe6f4, 1.55);
                dirLight.name = 'BattlefieldIndustrialSunLight';
                dirLight.userData.isBattlefieldLight = true;
                dirLight.position.set(160, 240, 120);
                dirLight.castShadow = true;
                dirLight.shadow.mapSize.width = 2048;
                dirLight.shadow.mapSize.height = 2048;
                dirLight.shadow.camera.left = -180;
                dirLight.shadow.camera.right = 180;
                dirLight.shadow.camera.top = 180;
                dirLight.shadow.camera.bottom = -180;
                dirLight.shadow.camera.near = 10;
                dirLight.shadow.camera.far = 650;
                dirLight.shadow.bias = -0.0005;
                this.rootGroup.add(dirLight);

                const hemiLight = new THREE.HemisphereLight(0x8fa8c2, 0x2a3038, 0.72);
                hemiLight.name = 'BattlefieldColdHemisphereLight';
                hemiLight.userData.isBattlefieldLight = true;
                this.rootGroup.add(hemiLight);
            }
        }

        _buildProceduralIndustrialBattlefield() {
            const THREE = global.THREE;
            this.buildings = [];
            this.spatialGrid.clear();

            this._setupBattlefieldAtmosphere();

            // 程式動態生成全套 PBR 材質貼圖（混凝土噪點、生鏽金屬波紋、瀝青路面標線、現代建築立面）
            const concretePBR = createConcretePBRTextures(THREE, this._disposables, 2, 2);
            const rustMetalPBR = createCorrugatedRustMetalPBRTextures(THREE, this._disposables);
            const asphaltPBR = createAsphaltRoadPBRTextures(THREE, this._disposables, 2, 72);
            const crossAsphaltPBR = createAsphaltRoadPBRTextures(THREE, this._disposables, 1, 24);
            const facadeTex = createSteppedBuildingFacadeTexture(THREE, this._disposables);

            const materials = {
                concrete: new THREE.MeshStandardMaterial({
                    color: 0x6c737b,
                    map: concretePBR.map || null,
                    bumpMap: concretePBR.bumpMap || null,
                    bumpScale: 0.08,
                    roughnessMap: concretePBR.roughnessMap || null,
                    roughness: 0.86,
                    metalness: 0.08
                }),
                darkConcrete: new THREE.MeshStandardMaterial({
                    color: 0x454b52,
                    map: concretePBR.map || null,
                    bumpMap: concretePBR.bumpMap || null,
                    bumpScale: 0.09,
                    roughness: 0.9,
                    metalness: 0.12
                }),
                tunnelConcrete: new THREE.MeshStandardMaterial({
                    color: 0x525860,
                    map: concretePBR.map || null,
                    bumpMap: concretePBR.bumpMap || null,
                    bumpScale: 0.1,
                    roughness: 0.85,
                    metalness: 0.12,
                    side: THREE.DoubleSide
                }),
                containerRustMetal: new THREE.MeshStandardMaterial({
                    color: 0xffffff, // 由 InstancedMesh.setColorAt 驅動多色工業塗裝
                    map: rustMetalPBR.map || null,
                    bumpMap: rustMetalPBR.bumpMap || null,
                    bumpScale: 0.14,
                    roughnessMap: rustMetalPBR.roughnessMap || null,
                    roughness: 0.62,
                    metalness: 0.58
                }),
                gantrySteel: new THREE.MeshStandardMaterial({
                    color: 0x2c343d,
                    bumpMap: concretePBR.bumpMap || null,
                    bumpScale: 0.04,
                    roughness: 0.46,
                    metalness: 0.78
                }),
                craneHazardYellow: new THREE.MeshStandardMaterial({
                    color: 0xb88628,
                    roughness: 0.52,
                    metalness: 0.45
                }),
                asphaltMain: new THREE.MeshStandardMaterial({
                    color: 0x2c3137,
                    map: asphaltPBR.map || null,
                    bumpMap: asphaltPBR.bumpMap || null,
                    bumpScale: 0.06,
                    roughnessMap: asphaltPBR.roughnessMap || null,
                    roughness: 0.88,
                    metalness: 0.06
                }),
                asphaltCross: new THREE.MeshStandardMaterial({
                    color: 0x2a2f35,
                    map: crossAsphaltPBR.map || null,
                    bumpMap: crossAsphaltPBR.bumpMap || null,
                    bumpScale: 0.06,
                    roughness: 0.88,
                    metalness: 0.06
                }),
                steppedFacade: new THREE.MeshStandardMaterial({
                    color: 0x727a84,
                    map: facadeTex || concretePBR.map || null,
                    bumpMap: concretePBR.bumpMap || null,
                    bumpScale: 0.05,
                    roughness: 0.56,
                    metalness: 0.32
                }),
                skybridgeGlassSteel: new THREE.MeshStandardMaterial({
                    color: 0x3b4d5e,
                    roughness: 0.34,
                    metalness: 0.68
                }),
                sandbagMat: new THREE.MeshStandardMaterial({
                    color: 0x7b7158,
                    bumpMap: concretePBR.bumpMap || null,
                    bumpScale: 0.12,
                    roughness: 0.94,
                    metalness: 0.02
                }),
                rustedTankMat: new THREE.MeshStandardMaterial({
                    color: 0x6b3e2b,
                    map: rustMetalPBR.map || null,
                    bumpMap: rustMetalPBR.bumpMap || null,
                    bumpScale: 0.12,
                    roughness: 0.74,
                    metalness: 0.64
                }),
                tunnelLightEmissive: new THREE.MeshBasicMaterial({
                    color: 0xffaa3b
                })
            };

            const matKeys = Object.keys(materials);
            for (let i = 0; i < matKeys.length; i++) {
                this._disposables.push(materials[matKeys[i]]);
            }

            // 1. 建構 2000 × 2000 固定座標系外圍工業邊界防牆
            this._buildBattlefieldPerimeterWalls(materials);

            // 2. 中央區塊：貫穿南北的直線型「模組化貨櫃物流樞紐」（InstancedMesh 陣列 ＋ 高架龍門吊）
            this._buildCentralContainerLogisticsHub(materials);

            // 3. 東側區塊：基於二維網格陣列生成的「現代階梯式建築群」（含樓梯井、矩形房間與懸空天橋）
            this._buildEastSteppedBuildingComplex(materials);

            // 4. 西側區塊：「幾何掩體防線與地下掩體通道」（Heightmap 丘陵 ＋ 防撞墩／沙包牆／油罐 ＋ 地下混凝土隧道）
            this._buildWestHillsAndBunkerTunnels(materials);
        }

        /**
         * 2000 × 2000 戰場四週邊界防爆圍牆（確保座標系邊界明確且不可越界）
         */
        _buildBattlefieldPerimeterWalls(materials) {
            const half = BATTLEFIELD_BOUNDS.halfSize; // 1000
            const wallThick = 4.0;
            const wallHeight = 14.0;
            const fullLen = BATTLEFIELD_BOUNDS.size + wallThick * 2;

            // 北牆 & 南牆
            this._addStructuralBox({
                id: 'perimeter_wall_north',
                kind: 'perimeter_wall',
                x: 0,
                z: -half - wallThick * 0.5,
                width: fullLen,
                height: wallHeight,
                depth: wallThick,
                yOffset: 0,
                useAbsoluteY: true,
                material: materials.darkConcrete,
                surfaceType: 'concrete'
            });
            this._addStructuralBox({
                id: 'perimeter_wall_south',
                kind: 'perimeter_wall',
                x: 0,
                z: half + wallThick * 0.5,
                width: fullLen,
                height: wallHeight,
                depth: wallThick,
                yOffset: 0,
                useAbsoluteY: true,
                material: materials.darkConcrete,
                surfaceType: 'concrete'
            });

            // 西牆 & 東牆
            this._addStructuralBox({
                id: 'perimeter_wall_west',
                kind: 'perimeter_wall',
                x: -half - wallThick * 0.5,
                z: 0,
                width: wallThick,
                height: wallHeight + 6.0,
                depth: fullLen,
                yOffset: 0,
                useAbsoluteY: true,
                material: materials.darkConcrete,
                surfaceType: 'concrete'
            });
            this._addStructuralBox({
                id: 'perimeter_wall_east',
                kind: 'perimeter_wall',
                x: half + wallThick * 0.5,
                z: 0,
                width: wallThick,
                height: wallHeight,
                depth: fullLen,
                yOffset: 0,
                useAbsoluteY: true,
                material: materials.darkConcrete,
                surfaceType: 'concrete'
            });
        }

        /**
         * 中央核心區塊（X ∈ [-220, +220], Z ∈ [-960, +960]）：
         *   - 貫穿南北的直線型「模組化貨櫃物流樞紐」
         *   - 使用 THREE.InstancedMesh 批量生成不同顏色與長寬規格的長方體貨櫃陣列
         *   - 固定演算法留出標準寬度的戰術通道與十字交火點
         *   - 高架龍門吊作為制高點狙擊平台（含可攀爬斜坡階梯與掩體護欄）
         */
        _buildCentralContainerLogisticsHub(materials) {
            const THREE = global.THREE;

            // A. 貫穿南北的中央瀝青主幹道與平行戰術通道
            const mainRoadGeo = new THREE.PlaneGeometry(24, 1960);
            mainRoadGeo.rotateX(-Math.PI * 0.5);
            this._disposables.push(mainRoadGeo);

            const mainRoadMesh = new THREE.Mesh(mainRoadGeo, materials.asphaltMain);
            mainRoadMesh.name = 'CentralNorthSouthLogisticsHighway';
            mainRoadMesh.position.set(0, 0.04, 0);
            mainRoadMesh.receiveShadow = true;
            this.rootGroup.add(mainRoadMesh);

            // 東西向十字交火幹道（每隔 80 單位一條，貫穿整個中央樞紐）
            const crossRoadGeo = new THREE.PlaneGeometry(440, 14);
            crossRoadGeo.rotateX(-Math.PI * 0.5);
            this._disposables.push(crossRoadGeo);

            for (let z = -880; z <= 880; z += 80) {
                const crossMesh = new THREE.Mesh(crossRoadGeo, materials.asphaltCross);
                crossMesh.position.set(0, 0.035, z);
                crossMesh.receiveShadow = true;
                this.rootGroup.add(crossMesh);
            }

            // B. 程式迴圈批量規劃貨櫃陣列（保留標準戰術通道與十字交火廣場）
            // 為每種規格建立獨立清單，最終用 4 個 InstancedMesh 一次渲染上千個貨櫃
            const buckets = CONTAINER_SPECS.map(() => []);
            const tmpColor = new THREE.Color();

            // 東西向貨櫃堆放列（排除中央主道 X ∈ [-14, +14] 及平行戰術通道 X = ±64, ±124, ±184）
            const laneCentersX = [
                -204, -196, -168, -160, -152, -144,
                -108, -100, -92, -84,
                -48, -40, -32, -24,
                24, 32, 40, 48,
                84, 92, 100, 108,
                144, 152, 160, 168, 196, 204
            ];

            let containerSeq = 0;
            for (let z = -936; z <= 936; z += 16) {
                // 1. 保留標準東西向戰術通道（每 80 單位寬 16 單位）
                const mod80 = ((z % 80) + 80) % 80;
                if (mod80 === 0 || mod80 === 72 || mod80 === 8) {
                    continue;
                }

                // 2. 主要十字交火點廣場（Z = -480, -240, 0, +240, +480 附近擴展為 40×40 交火區）
                const nearMajorCross =
                    Math.abs(z) < 22 ||
                    Math.abs(z - 240) < 22 ||
                    Math.abs(z + 240) < 22 ||
                    Math.abs(z - 480) < 22 ||
                    Math.abs(z + 480) < 22;

                for (let ix = 0; ix < laneCentersX.length; ix++) {
                    const cx = laneCentersX[ix];

                    // 十字交火廣場內側清空，僅留外圍掩體
                    if (nearMajorCross && Math.abs(cx) < 42) {
                        continue;
                    }

                    // 避開高架龍門吊支撐柱落點（Z = -640, -320, 0, +320, +640 的 X = ±22 處）
                    const nearCraneZ =
                        Math.abs(z + 640) < 12 ||
                        Math.abs(z + 320) < 12 ||
                        Math.abs(z) < 12 ||
                        Math.abs(z - 320) < 12 ||
                        Math.abs(z - 640) < 12;
                    if (nearCraneZ && Math.abs(Math.abs(cx) - 22) < 6) {
                        continue;
                    }

                    const hVal = hash2D(ix, z, 101);
                    // 留出約 24% 隨機戰術穿插小巷與 L 型拐角
                    if (hVal < 0.24) continue;

                    const specIdx = Math.floor(hash2D(ix, z, 202) * CONTAINER_SPECS.length) % CONTAINER_SPECS.length;
                    const spec = CONTAINER_SPECS[specIdx];

                    // 決定堆疊層數（1 至 3 層，靠近主幹道較低以保持視線通透，外圍可達 3 層）
                    const stackSeed = hash2D(ix, z, 303);
                    let tiers = 1;
                    if (Math.abs(cx) > 36 && stackSeed > 0.45) tiers = 2;
                    if (Math.abs(cx) > 88 && stackSeed > 0.78) tiers = 3;

                    // 偶爾旋轉 90 度形成橫向交火掩體（僅限單層且不侵犯通道）
                    const rotated90 = (tiers === 1 && hash2D(ix, z, 404) > 0.88 && spec.depth <= 9.2);
                    const rotY = rotated90 ? Math.PI * 0.5 : 0;
                    const effW = rotated90 ? spec.depth : spec.width;
                    const effD = rotated90 ? spec.width : spec.depth;

                    let currentBaseY = 0;
                    for (let t = 0; t < tiers; t++) {
                        const colorIdx = Math.floor(hash2D(ix + t * 7, z + t * 13, 505) * CONTAINER_PALETTE.length) % CONTAINER_PALETTE.length;
                        const hexColor = CONTAINER_PALETTE[colorIdx];

                        buckets[specIdx].push({
                            x: cx,
                            y: currentBaseY + spec.height * 0.5,
                            z: z,
                            rotY: rotY,
                            colorHex: hexColor
                        });

                        // 註冊純邏輯 AABB 碰撞箱至空間雜湊網格與物理引擎
                        this._registerLogicalCollider({
                            id: 'container_' + (containerSeq++),
                            kind: 'shipping_container',
                            x: cx,
                            z: z,
                            width: effW,
                            height: spec.height,
                            depth: effD,
                            baseY: currentBaseY,
                            rotY: rotY,
                            surfaceType: 'steel',
                            blocksMovement: true,
                            blocksBullets: true
                        });

                        currentBaseY += spec.height;
                    }
                }
            }

            // 建立 4 個 InstancedMesh 批次渲染所有規格貨櫃（極低 Draw Call）
            const dummy = new THREE.Object3D();
            for (let s = 0; s < CONTAINER_SPECS.length; s++) {
                const list = buckets[s];
                if (list.length === 0) continue;

                const spec = CONTAINER_SPECS[s];
                const geo = new THREE.BoxGeometry(spec.width, spec.height, spec.depth);
                this._disposables.push(geo);

                const instMesh = new THREE.InstancedMesh(geo, materials.containerRustMetal, list.length);
                instMesh.name = 'ContainerArray_Instanced_' + spec.id;
                instMesh.castShadow = true;
                instMesh.receiveShadow = true;

                for (let i = 0; i < list.length; i++) {
                    const item = list[i];
                    dummy.position.set(item.x, item.y, item.z);
                    dummy.rotation.set(0, item.rotY, 0);
                    dummy.scale.set(1, 1, 1);
                    dummy.updateMatrix();
                    instMesh.setMatrixAt(i, dummy.matrix);

                    tmpColor.setHex(item.colorHex);
                    instMesh.setColorAt(i, tmpColor);
                }

                instMesh.instanceMatrix.needsUpdate = true;
                if (instMesh.instanceColor) {
                    instMesh.instanceColor.needsUpdate = true;
                }
                this.rootGroup.add(instMesh);
            }

            // 十字交火點的低矮混凝土防撞掩體（提供近距離交火點胸前掩體）
            const crossZList = [-480, -240, 0, 240, 480];
            for (let c = 0; c < crossZList.length; c++) {
                const cz = crossZList[c];
                const offsets = [
                    { x: -16, z: cz - 14, rotY: 0.25 },
                    { x: 16, z: cz + 14, rotY: 0.25 },
                    { x: -16, z: cz + 14, rotY: -0.25 },
                    { x: 16, z: cz - 14, rotY: -0.25 }
                ];
                for (let k = 0; k < offsets.length; k++) {
                    const ob = offsets[k];
                    this._addStructuralBox({
                        id: 'crossfire_barrier_' + c + '_' + k,
                        kind: 'jersey_barrier',
                        x: ob.x,
                        z: ob.z,
                        width: 4.8,
                        height: 1.25,
                        depth: 1.0,
                        rotY: ob.rotY,
                        material: materials.concrete,
                        surfaceType: 'concrete'
                    });
                }
            }

            // C. 高架龍門吊（制高點狙擊平台，橫跨中央物流主幹道）
            const craneZPositions = [-640, -320, 0, 320, 640];
            for (let i = 0; i < craneZPositions.length; i++) {
                this._buildOverheadGantryCrane(i, craneZPositions[i], materials);
            }
        }

        /**
         * 建構高架龍門吊制高點狙擊平台（含四足鋼架、走道甲板、射擊縫護欄、天車吊臂與可攀爬斜坡階梯）
         */
        _buildOverheadGantryCrane(index, zCenter, materials) {
            const spanHalfX = 22.0;   // 橫跨 44 單位寬度
            const legHalfZ = 3.2;
            const deckY = 13.6;       // 狙擊平台甲板高度
            const beamTopY = 17.4;    // 頂部吊車主樑高度
            const prefix = 'gantry_crane_' + index;

            // 1. 四根重型垂直鋼結構支柱
            const legCoords = [
                { x: -spanHalfX, z: zCenter - legHalfZ },
                { x: -spanHalfX, z: zCenter + legHalfZ },
                { x: spanHalfX,  z: zCenter - legHalfZ },
                { x: spanHalfX,  z: zCenter + legHalfZ }
            ];
            for (let i = 0; i < legCoords.length; i++) {
                this._addStructuralBox({
                    id: prefix + '_leg_' + i,
                    kind: 'gantry_leg',
                    x: legCoords[i].x,
                    z: legCoords[i].z,
                    width: 1.2,
                    height: beamTopY,
                    depth: 1.2,
                    yOffset: 0,
                    useAbsoluteY: true,
                    material: materials.gantrySteel,
                    surfaceType: 'steel'
                });
            }

            // 側向水平聯絡橫樑
            [-spanHalfX, spanHalfX].forEach((lx, sideIdx) => {
                this._addStructuralBox({
                    id: prefix + '_side_tie_' + sideIdx,
                    kind: 'gantry_beam',
                    x: lx,
                    z: zCenter,
                    width: 0.9,
                    height: 0.9,
                    depth: legHalfZ * 2 + 1.2,
                    yOffset: 6.5,
                    useAbsoluteY: true,
                    material: materials.gantrySteel,
                    surfaceType: 'steel'
                });
            });

            // 2. 高架狙擊平台主甲板（可站立行走，俯瞰整條南北貨櫃物流樞紐）
            const deckWidth = spanHalfX * 2 + 3.6;
            const deckDepth = 5.4;
            this._addStructuralBox({
                id: prefix + '_sniper_deck',
                kind: 'sniper_platform',
                x: 0,
                z: zCenter,
                width: deckWidth,
                height: 0.55,
                depth: deckDepth,
                yOffset: deckY - 0.55,
                useAbsoluteY: true,
                material: materials.gantrySteel,
                surfaceType: 'steel'
            });

            // 3. 狙擊平台南北兩側防彈護欄（分段設計，中央留出射擊窗口與兩端樓梯入口）
            const railSegments = [
                { x: -13.5, w: 12.0 },
                { x: 0.0,   w: 11.0 },
                { x: 13.5,  w: 12.0 }
            ];
            for (let r = 0; r < railSegments.length; r++) {
                const seg = railSegments[r];
                // 北側胸牆護欄
                this._addStructuralBox({
                    id: prefix + '_rail_n_' + r,
                    kind: 'sniper_parapet',
                    x: seg.x,
                    z: zCenter - deckDepth * 0.5 + 0.18,
                    width: seg.w,
                    height: 1.12,
                    depth: 0.24,
                    yOffset: deckY,
                    useAbsoluteY: true,
                    material: materials.craneHazardYellow,
                    surfaceType: 'steel'
                });
                // 南側胸牆護欄
                this._addStructuralBox({
                    id: prefix + '_rail_s_' + r,
                    kind: 'sniper_parapet',
                    x: seg.x,
                    z: zCenter + deckDepth * 0.5 - 0.18,
                    width: seg.w,
                    height: 1.12,
                    depth: 0.24,
                    yOffset: deckY,
                    useAbsoluteY: true,
                    material: materials.craneHazardYellow,
                    surfaceType: 'steel'
                });
            }

            // 4. 頂部起重機雙主樑與懸臂天車（視覺地標）
            this._addStructuralBox({
                id: prefix + '_top_girder_n',
                kind: 'gantry_girder',
                x: 0,
                z: zCenter - legHalfZ,
                width: deckWidth + 8.0,
                height: 1.35,
                depth: 1.1,
                yOffset: beamTopY,
                useAbsoluteY: true,
                material: materials.craneHazardYellow,
                surfaceType: 'steel',
                blocksMovement: false
            });
            this._addStructuralBox({
                id: prefix + '_top_girder_s',
                kind: 'gantry_girder',
                x: 0,
                z: zCenter + legHalfZ,
                width: deckWidth + 8.0,
                height: 1.35,
                depth: 1.1,
                yOffset: beamTopY,
                useAbsoluteY: true,
                material: materials.craneHazardYellow,
                surfaceType: 'steel',
                blocksMovement: false
            });

            // 頂部天車駕駛艙
            const trolleyX = ((index % 3) - 1) * 9.5;
            this._addStructuralBox({
                id: prefix + '_trolley_cab',
                kind: 'gantry_trolley',
                x: trolleyX,
                z: zCenter,
                width: 4.2,
                height: 1.8,
                depth: legHalfZ * 2 + 1.8,
                yOffset: beamTopY + 1.35,
                useAbsoluteY: true,
                material: materials.gantrySteel,
                surfaceType: 'steel',
                blocksMovement: false
            });

            // 5. 東西兩側可攀爬斜坡階梯（從地面 y = 0 登上 y = 13.6 狙擊平台）
            const stairDir = index % 2 === 0 ? 1 : -1;
            this._addWalkableRampStairs({
                id: prefix + '_stair_west',
                startX: -spanHalfX - 1.2,
                endX: -spanHalfX - 1.2,
                startZ: zCenter + stairDir * 24.0,
                endZ: zCenter + stairDir * (deckDepth * 0.5),
                startY: 0,
                endY: deckY,
                width: 2.6,
                steps: 24,
                material: materials.gantrySteel,
                surfaceType: 'steel'
            });

            this._addWalkableRampStairs({
                id: prefix + '_stair_east',
                startX: spanHalfX + 1.2,
                endX: spanHalfX + 1.2,
                startZ: zCenter - stairDir * 24.0,
                endZ: zCenter - stairDir * (deckDepth * 0.5),
                startY: 0,
                endY: deckY,
                width: 2.6,
                steps: 24,
                material: materials.gantrySteel,
                surfaceType: 'steel'
            });
        }

        // ====================================================================
        // 8. 東側區塊（X ∈ [+240, +960], Z ∈ [-920, +920]）：
        //    基於二維網格陣列（Grid Array）生成的「現代階梯式建築群」
        // ====================================================================

        _buildEastSteppedBuildingComplex(materials) {
            const THREE = global.THREE;

            // 二維網格陣列定義（8 欄 × 20 列，網格間距 90 單位，保留 22 單位寬街道）
            const gridCols = 8;
            const gridRows = 20;
            const startX = 285;
            const startZ = -855;
            const pitchX = 90;
            const pitchZ = 90;

            // 鋪設東側都市網格柏油道路底網
            const eastRoadNSGeo = new THREE.PlaneGeometry(18, 1880);
            eastRoadNSGeo.rotateX(-Math.PI * 0.5);
            this._disposables.push(eastRoadNSGeo);

            for (let c = 0; c <= gridCols; c++) {
                const roadX = startX - pitchX * 0.5 + c * pitchX;
                const roadMesh = new THREE.Mesh(eastRoadNSGeo, materials.asphaltMain);
                roadMesh.position.set(roadX, 0.03, 0);
                roadMesh.receiveShadow = true;
                this.rootGroup.add(roadMesh);
            }

            const eastRoadEWGeo = new THREE.PlaneGeometry(760, 18);
            eastRoadEWGeo.rotateX(-Math.PI * 0.5);
            this._disposables.push(eastRoadEWGeo);

            for (let r = 0; r <= gridRows; r++) {
                const roadZ = startZ - pitchZ * 0.5 + r * pitchZ;
                const roadMesh = new THREE.Mesh(eastRoadEWGeo, materials.asphaltCross);
                roadMesh.position.set(600, 0.025, roadZ);
                roadMesh.receiveShadow = true;
                this.rootGroup.add(roadMesh);
            }

            // 記錄每個網格單元的建築結構元資料，供後續生成相鄰樓頂懸空天橋
            const cellGrid = Array.from({ length: gridRows }, () => new Array(gridCols).fill(null));

            for (let r = 0; r < gridRows; r++) {
                for (let c = 0; c < gridCols; c++) {
                    // 保留約 18% 網格作為戰術廣場／空地
                    const cellRand = hash2D(c, r, 701);
                    if (cellRand < 0.18 && !(c === 0 && Math.abs(r - 10) <= 1)) {
                        continue;
                    }

                    const cx = startX + c * pitchX;
                    const cz = startZ + r * pitchZ;
                    const floors = 2 + Math.floor(hash2D(c, r, 702) * 3); // 2 至 4 層現代階梯式建築
                    const baseW = 42;
                    const baseD = 42;

                    const bldgMeta = this._buildSingleSteppedBuilding(
                        `east_stepped_bldg_${r}_${c}`,
                        cx,
                        cz,
                        baseW,
                        baseD,
                        floors,
                        c,
                        r,
                        materials
                    );
                    cellGrid[r][c] = bldgMeta;
                }
            }

            // 懸空天橋將相鄰樓頂串聯（立體攻防動線）
            let bridgeCount = 0;
            for (let r = 0; r < gridRows; r++) {
                for (let c = 0; c < gridCols; c++) {
                    const curr = cellGrid[r][c];
                    if (!curr) continue;

                    // 東西向相鄰建築天橋（連接 c 與 c + 1）
                    if (c + 1 < gridCols && cellGrid[r][c + 1]) {
                        const eastNeighbor = cellGrid[r][c + 1];
                        if (hash2D(c, r, 801) > 0.36) {
                            const bridgeLevel = Math.min(curr.bridgeDeckIndex, eastNeighbor.bridgeDeckIndex);
                            const deckY = curr.tierTopYs[bridgeLevel];
                            const xStart = curr.x + curr.tierHalfWidths[bridgeLevel];
                            const xEnd = eastNeighbor.x - eastNeighbor.tierHalfWidths[bridgeLevel];
                            if (xEnd > xStart + 4) {
                                this._buildRooftopSkybridge(
                                    `skybridge_ew_${bridgeCount++}`,
                                    xStart,
                                    xEnd,
                                    curr.z,
                                    curr.z,
                                    deckY,
                                    materials
                                );
                            }
                        }
                    }

                    // 南北向相鄰建築天橋（連接 r 與 r + 1）
                    if (r + 1 < gridRows && cellGrid[r + 1][c]) {
                        const southNeighbor = cellGrid[r + 1][c];
                        if (hash2D(c, r, 802) > 0.42) {
                            const bridgeLevel = Math.min(curr.bridgeDeckIndex, southNeighbor.bridgeDeckIndex);
                            const deckY = curr.tierTopYs[bridgeLevel];
                            const zStart = curr.z + curr.tierHalfDepths[bridgeLevel];
                            const zEnd = southNeighbor.z - southNeighbor.tierHalfDepths[bridgeLevel];
                            if (zEnd > zStart + 4) {
                                this._buildRooftopSkybridge(
                                    `skybridge_ns_${bridgeCount++}`,
                                    curr.x,
                                    curr.x,
                                    zStart,
                                    zEnd,
                                    deckY,
                                    materials
                                );
                            }
                        }
                    }
                }
            }
        }

        /**
         * 建構單棟「現代階梯式建築」：
         *   - 程式動態堆疊樓層模組（底層大廳、標準辦公層、帶女兒牆的平頂天台）
         *   - 階梯內縮形成多層外部露台
         *   - 內部簡化為標準化樓梯井與規則矩形房間
         */
        _buildSingleSteppedBuilding(idPrefix, cx, cz, baseW, baseD, floors, gridC, gridR, materials) {
            const wallThick = 0.6;
            const slabThick = 0.42;
            const lobbyHeight = 4.6;
            const officeHeight = 4.0;
            const parapetH = 1.12;

            const tierTopYs = [];
            const tierHalfWidths = [];
            const tierHalfDepths = [];

            // 階梯內縮方向（依網格座標變化，使建築群呈現自然高低錯落）
            const stepDirX = (gridC % 2 === 0) ? -1 : 1;
            const stepDirZ = (gridR % 2 === 0) ? -1 : 1;

            let currentY = 0;
            let currCenterX = cx;
            let currCenterZ = cz;
            let currW = baseW;
            let currD = baseD;

            for (let f = 0; f < floors; f++) {
                const isGroundLobby = (f === 0);
                const floorH = isGroundLobby ? lobbyHeight : officeHeight;
                const mat = isGroundLobby ? materials.concrete : materials.steppedFacade;

                // 非底層時執行階梯式內縮（縮減 8 單位並偏移 4 單位，在單側形成 8 單位寬露台）
                if (!isGroundLobby) {
                    const shrink = 8.0;
                    currW = Math.max(18, currW - shrink);
                    currD = Math.max(18, currD - shrink);
                    currCenterX += stepDirX * (shrink * 0.5);
                    currCenterZ += stepDirZ * (shrink * 0.5);
                }

                const halfW = currW * 0.5;
                const halfD = currD * 0.5;
                const doorGap = isGroundLobby ? 6.4 : 4.2; // 底層大廳寬大門廊，上層露台出口
                const sideSegW = (currW - doorGap) * 0.5;
                const sideSegD = (currD - doorGap) * 0.5;

                // 四面外牆（均留出標準化中軸門洞，方便進出大廳與階梯露台）
                // 北牆 & 南牆
                [-1, 1].forEach((dirZ, idxZ) => {
                    const wz = currCenterZ + dirZ * (halfD - wallThick * 0.5);
                    this._addStructuralBox({
                        id: `${idPrefix}_f${f}_wall_z${idxZ}_L`,
                        kind: 'building_wall',
                        x: currCenterX - (doorGap * 0.5 + sideSegW * 0.5),
                        z: wz,
                        width: sideSegW,
                        height: floorH,
                        depth: wallThick,
                        yOffset: currentY,
                        useAbsoluteY: true,
                        material: mat,
                        surfaceType: 'concrete'
                    });
                    this._addStructuralBox({
                        id: `${idPrefix}_f${f}_wall_z${idxZ}_R`,
                        kind: 'building_wall',
                        x: currCenterX + (doorGap * 0.5 + sideSegW * 0.5),
                        z: wz,
                        width: sideSegW,
                        height: floorH,
                        depth: wallThick,
                        yOffset: currentY,
                        useAbsoluteY: true,
                        material: mat,
                        surfaceType: 'concrete'
                    });
                    // 門楣過樑
                    this._addStructuralBox({
                        id: `${idPrefix}_f${f}_lintel_z${idxZ}`,
                        kind: 'building_lintel',
                        x: currCenterX,
                        z: wz,
                        width: doorGap,
                        height: 1.1,
                        depth: wallThick,
                        yOffset: currentY + floorH - 1.1,
                        useAbsoluteY: true,
                        material: mat,
                        surfaceType: 'concrete'
                    });
                });

                // 西牆 & 東牆
                [-1, 1].forEach((dirX, idxX) => {
                    const wx = currCenterX + dirX * (halfW - wallThick * 0.5);
                    this._addStructuralBox({
                        id: `${idPrefix}_f${f}_wall_x${idxX}_N`,
                        kind: 'building_wall',
                        x: wx,
                        z: currCenterZ - (doorGap * 0.5 + sideSegD * 0.5),
                        width: wallThick,
                        height: floorH,
                        depth: sideSegD,
                        yOffset: currentY,
                        useAbsoluteY: true,
                        material: mat,
                        surfaceType: 'concrete'
                    });
                    this._addStructuralBox({
                        id: `${idPrefix}_f${f}_wall_x${idxX}_S`,
                        kind: 'building_wall',
                        x: wx,
                        z: currCenterZ + (doorGap * 0.5 + sideSegD * 0.5),
                        width: wallThick,
                        height: floorH,
                        depth: sideSegD,
                        yOffset: currentY,
                        useAbsoluteY: true,
                        material: mat,
                        surfaceType: 'concrete'
                    });
                    this._addStructuralBox({
                        id: `${idPrefix}_f${f}_lintel_x${idxX}`,
                        kind: 'building_lintel',
                        x: wx,
                        z: currCenterZ,
                        width: wallThick,
                        height: 1.1,
                        depth: doorGap,
                        yOffset: currentY + floorH - 1.1,
                        useAbsoluteY: true,
                        material: mat,
                        surfaceType: 'concrete'
                    });
                });

                // 內部簡化為規則矩形房間分隔牆（留出寬敞通行門洞）
                const innerRoomSpan = currW - wallThick * 2 - 4.0;
                if (innerRoomSpan > 8) {
                    const segLen = (innerRoomSpan - 3.6) * 0.5;
                    this._addStructuralBox({
                        id: `${idPrefix}_f${f}_inner_part_L`,
                        kind: 'interior_partition',
                        x: currCenterX - (1.8 + segLen * 0.5),
                        z: currCenterZ - 2.2,
                        width: segLen,
                        height: floorH - slabThick,
                        depth: 0.4,
                        yOffset: currentY,
                        useAbsoluteY: true,
                        material: materials.concrete,
                        surfaceType: 'concrete'
                    });
                    this._addStructuralBox({
                        id: `${idPrefix}_f${f}_inner_part_R`,
                        kind: 'interior_partition',
                        x: currCenterX + (1.8 + segLen * 0.5),
                        z: currCenterZ - 2.2,
                        width: segLen,
                        height: floorH - slabThick,
                        depth: 0.4,
                        yOffset: currentY,
                        useAbsoluteY: true,
                        material: materials.concrete,
                        surfaceType: 'concrete'
                    });
                }

                // 樓層頂板（除樓梯井開口區域外覆蓋整層，構成上一層地板或階梯平頂露台）
                const roofY = currentY + floorH;
                const stairShaftW = 3.8;
                const stairShaftD = 9.0;
                const stairX = currCenterX + halfW - 3.4;
                const stairZ = currCenterZ;

                // 主樓板（西側大塊樓板，避開東側樓梯井）
                const mainSlabW = currW - stairShaftW - 1.2;
                this._addStructuralBox({
                    id: `${idPrefix}_f${f}_slab_main`,
                    kind: 'floor_slab',
                    x: currCenterX - (currW - mainSlabW) * 0.5,
                    z: currCenterZ,
                    width: mainSlabW,
                    height: slabThick,
                    depth: currD,
                    yOffset: roofY - slabThick,
                    useAbsoluteY: true,
                    material: materials.concrete,
                    surfaceType: 'concrete'
                });

                // 樓梯井北側與南側補齊樓板
                const endSlabD = (currD - stairShaftD) * 0.5;
                if (endSlabD > 0.5) {
                    this._addStructuralBox({
                        id: `${idPrefix}_f${f}_slab_stair_n`,
                        kind: 'floor_slab',
                        x: stairX,
                        z: currCenterZ - (stairShaftD * 0.5 + endSlabD * 0.5),
                        width: stairShaftW + 1.2,
                        height: slabThick,
                        depth: endSlabD,
                        yOffset: roofY - slabThick,
                        useAbsoluteY: true,
                        material: materials.concrete,
                        surfaceType: 'concrete'
                    });
                    this._addStructuralBox({
                        id: `${idPrefix}_f${f}_slab_stair_s`,
                        kind: 'floor_slab',
                        x: stairX,
                        z: currCenterZ + (stairShaftD * 0.5 + endSlabD * 0.5),
                        width: stairShaftW + 1.2,
                        height: slabThick,
                        depth: endSlabD,
                        yOffset: roofY - slabThick,
                        useAbsoluteY: true,
                        material: materials.concrete,
                        surfaceType: 'concrete'
                    });
                }

                // 標準化內部樓梯井斜坡梯段（連接本層地板 currentY 至上一層樓板 roofY）
                const climbDir = (f % 2 === 0) ? 1 : -1;
                this._addWalkableRampStairs({
                    id: `${idPrefix}_f${f}_stairwell`,
                    startX: stairX,
                    endX: stairX,
                    startZ: stairZ - climbDir * (stairShaftD * 0.46),
                    endZ: stairZ + climbDir * (stairShaftD * 0.46),
                    startY: currentY,
                    endY: roofY,
                    width: stairShaftW - 0.4,
                    steps: 10,
                    material: materials.darkConcrete,
                    surfaceType: 'concrete'
                });

                // 帶女兒牆的平頂天台／露台護欄（外露露台與頂層天台皆配置胸前女兒牆）
                const isTopRoof = (f === floors - 1);
                this._buildRoofParapetPerimeter(
                    `${idPrefix}_f${f}_parapet`,
                    currCenterX,
                    currCenterZ,
                    currW,
                    currD,
                    roofY,
                    parapetH,
                    materials.darkConcrete,
                    isTopRoof
                );

                tierTopYs.push(roofY);
                tierHalfWidths.push(halfW);
                tierHalfDepths.push(halfD);

                currentY = roofY;
            }

            return {
                id: idPrefix,
                x: cx,
                z: cz,
                floors: floors,
                tierTopYs: tierTopYs,
                tierHalfWidths: tierHalfWidths,
                tierHalfDepths: tierHalfDepths,
                bridgeDeckIndex: Math.max(0, floors - 2)
            };
        }

        /**
         * 建構平頂天台與階梯露台四周混凝土女兒牆（預留天橋與射擊缺口）
         */
        _buildRoofParapetPerimeter(prefix, cx, cz, width, depth, baseY, height, material, isTopRoof) {
            const thick = 0.52;
            const gap = isTopRoof ? 3.2 : 4.6;
            const segW = Math.max(2.0, (width - gap) * 0.5);
            const segD = Math.max(2.0, (depth - gap) * 0.5);

            // 北 & 南女兒牆
            [-1, 1].forEach((dirZ, idx) => {
                const pz = cz + dirZ * (depth * 0.5 - thick * 0.5);
                this._addStructuralBox({
                    id: `${prefix}_z${idx}_L`,
                    kind: 'roof_parapet',
                    x: cx - (gap * 0.5 + segW * 0.5),
                    z: pz,
                    width: segW,
                    height: height,
                    depth: thick,
                    yOffset: baseY,
                    useAbsoluteY: true,
                    material: material,
                    surfaceType: 'concrete'
                });
                this._addStructuralBox({
                    id: `${prefix}_z${idx}_R`,
                    kind: 'roof_parapet',
                    x: cx + (gap * 0.5 + segW * 0.5),
                    z: pz,
                    width: segW,
                    height: height,
                    depth: thick,
                    yOffset: baseY,
                    useAbsoluteY: true,
                    material: material,
                    surfaceType: 'concrete'
                });
            });

            // 西 & 東女兒牆
            [-1, 1].forEach((dirX, idx) => {
                const px = cx + dirX * (width * 0.5 - thick * 0.5);
                this._addStructuralBox({
                    id: `${prefix}_x${idx}_N`,
                    kind: 'roof_parapet',
                    x: px,
                    z: cz - (gap * 0.5 + segD * 0.5),
                    width: thick,
                    height: height,
                    depth: segD,
                    yOffset: baseY,
                    useAbsoluteY: true,
                    material: material,
                    surfaceType: 'concrete'
                });
                this._addStructuralBox({
                    id: `${prefix}_x${idx}_S`,
                    kind: 'roof_parapet',
                    x: px,
                    z: cz + (gap * 0.5 + segD * 0.5),
                    width: thick,
                    height: height,
                    depth: segD,
                    yOffset: baseY,
                    useAbsoluteY: true,
                    material: material,
                    surfaceType: 'concrete'
                });
            });
        }

        /**
         * 建構串聯相鄰樓頂的懸空天橋（鋼構橋面＋兩側胸前護欄＋頂部桁架）
         */
        _buildRooftopSkybridge(id, x0, x1, z0, z1, deckY, materials) {
            const alongX = Math.abs(x1 - x0) >= Math.abs(z1 - z0);
            const cx = (x0 + x1) * 0.5;
            const cz = (z0 + z1) * 0.5;
            const span = alongX ? Math.abs(x1 - x0) + 1.6 : Math.abs(z1 - z0) + 1.6;
            const bridgeW = 4.4;

            // 天橋底板
            this._addStructuralBox({
                id: id + '_deck',
                kind: 'skybridge_deck',
                x: cx,
                z: cz,
                width: alongX ? span : bridgeW,
                height: 0.45,
                depth: alongX ? bridgeW : span,
                yOffset: deckY - 0.45,
                useAbsoluteY: true,
                material: materials.skybridgeGlassSteel,
                surfaceType: 'steel'
            });

            // 兩側防護護欄
            [-1, 1].forEach((side, idx) => {
                const offset = side * (bridgeW * 0.5 - 0.16);
                this._addStructuralBox({
                    id: id + '_rail_' + idx,
                    kind: 'skybridge_rail',
                    x: alongX ? cx : cx + offset,
                    z: alongX ? cz + offset : cz,
                    width: alongX ? span : 0.25,
                    height: 1.15,
                    depth: alongX ? 0.25 : span,
                    yOffset: deckY,
                    useAbsoluteY: true,
                    material: materials.craneHazardYellow,
                    surfaceType: 'steel'
                });
            });

            // 頂部工業鋼樑框（視覺辨識）
            this._addStructuralBox({
                id: id + '_overhead_truss',
                kind: 'skybridge_truss',
                x: cx,
                z: cz,
                width: alongX ? span : bridgeW,
                height: 0.28,
                depth: alongX ? bridgeW : span,
                yOffset: deckY + 3.2,
                useAbsoluteY: true,
                material: materials.gantrySteel,
                surfaceType: 'steel',
                blocksMovement: false
            });
        }

        // ====================================================================
        // 9. 西側區塊（X ∈ [-960, -240], Z ∈ [-920, +920]）：
        //    「幾何掩體防線與地下掩體通道」
        // ====================================================================

        _buildWestHillsAndBunkerTunnels(materials) {
            const THREE = global.THREE;
            const hm = this.westHeightmap;

            // A. 由 Heightmap 陣列生成低多邊形硬表面起伏丘陵地形網格
            const width = hm.maxX - hm.minX;
            const depth = hm.maxZ - hm.minZ;
            const segX = hm.cols - 1;
            const segZ = hm.rows - 1;

            const hillGeo = new THREE.PlaneGeometry(width, depth, segX, segZ);
            hillGeo.rotateX(-Math.PI * 0.5);

            const posAttr = hillGeo.attributes.position;
            const colors = new Float32Array(posAttr.count * 3);
            const lowColor = new THREE.Color(0x3a4148);  // 谷地冷灰岩色
            const midColor = new THREE.Color(0x525a62);  // 山坡混凝土岩層色
            const highColor = new THREE.Color(0x6b737c); // 山脊高地風化灰色
            const tmpCol = new THREE.Color();

            for (let i = 0; i < posAttr.count; i++) {
                const vx = posAttr.getX(i) + (hm.minX + hm.maxX) * 0.5;
                const vz = posAttr.getZ(i) + (hm.minZ + hm.maxZ) * 0.5;
                const vy = hm.sampleHeight(vx, vz);
                posAttr.setY(i, vy);

                if (vy < 4.5) {
                    tmpCol.copy(lowColor).lerp(midColor, clamp(vy / 4.5, 0, 1));
                } else {
                    tmpCol.copy(midColor).lerp(highColor, clamp((vy - 4.5) / 9.0, 0, 1));
                }
                colors[i * 3] = tmpCol.r;
                colors[i * 3 + 1] = tmpCol.g;
                colors[i * 3 + 2] = tmpCol.b;
            }

            hillGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
            hillGeo.computeVertexNormals();
            this._disposables.push(hillGeo);

            const hillMat = new THREE.MeshStandardMaterial({
                vertexColors: true,
                flatShading: true, // 低多邊形硬表面寫實切面感
                roughness: 0.9,
                metalness: 0.08
            });
            this._disposables.push(hillMat);

            const hillMesh = new THREE.Mesh(hillGeo, hillMat);
            hillMesh.name = 'WestHeightmapRollingHills';
            hillMesh.position.set((hm.minX + hm.maxX) * 0.5, 0, (hm.minZ + hm.maxZ) * 0.5);
            hillMesh.receiveShadow = true;
            hillMesh.castShadow = true;
            this.rootGroup.add(hillMesh);

            // B. 筆直且結構對稱的地下混凝土隧道與地表掩體入口
            this._buildSymmetricalUndergroundTunnels(materials);

            // C. 丘陵地表幾何掩體防線（混凝土防撞墩、戰術沙包牆、廢棄油罐）
            this._buildWestSurfaceGeometricCover(materials);
        }

        /**
         * 建構筆直且結構對稱的地下混凝土隧道網路（3 條東西向隧道 ＋ 1 條南北向主幹隧道 ＋ 6 座地表入口）
         */
        _buildSymmetricalUndergroundTunnels(materials) {
            const THREE = global.THREE;
            const hm = this.westHeightmap;
            const floorY = hm.tunnelFloorY;     // -5.6
            const ceilY = hm.tunnelCeilingY;    // -1.2
            const innerH = ceilY - floorY;      // 4.4
            const innerW = 8.4;
            const wallThick = 0.85;
            const slabThick = 0.75;

            const lightBarGeo = new THREE.BoxGeometry(0.28, 0.14, 2.4);
            this._disposables.push(lightBarGeo);
            const lightTransforms = [];

            // 1. 三條對稱東西向地下混凝土隧道（Z = -480, 0, +480）
            for (let i = 0; i < hm.tunnelZLines.length; i++) {
                const tz = hm.tunnelZLines[i];
                const xStart = hm.portalWestX; // -754
                const xEnd = hm.portalEastX;   // -286
                const spanX = xEnd - xStart;   // 468
                const cx = (xStart + xEnd) * 0.5; // -520
                const prefix = `underground_tunnel_ew_${i}`;

                // 隧道混凝土底板
                this._addStructuralBox({
                    id: prefix + '_floor',
                    kind: 'tunnel_floor',
                    x: cx,
                    z: tz,
                    width: spanX + 36,
                    height: slabThick,
                    depth: innerW + wallThick * 2,
                    yOffset: floorY - slabThick,
                    useAbsoluteY: true,
                    material: materials.tunnelConcrete,
                    surfaceType: 'concrete'
                });

                // 隧道頂板（位於丘陵山體下方）
                this._addStructuralBox({
                    id: prefix + '_ceiling',
                    kind: 'tunnel_ceiling',
                    x: cx,
                    z: tz,
                    width: spanX,
                    height: slabThick,
                    depth: innerW + wallThick * 2,
                    yOffset: ceilY,
                    useAbsoluteY: true,
                    material: materials.tunnelConcrete,
                    surfaceType: 'concrete'
                });

                // 隧道北側與南側混凝土側牆（在 X = -520 南北向主幹交會處留出 8.4 單位連通開口）
                const halfSpan = (spanX - innerW) * 0.5;
                [-1, 1].forEach((dirZ, zIdx) => {
                    const wz = tz + dirZ * (innerW * 0.5 + wallThick * 0.5);
                    // 西段側牆
                    this._addStructuralBox({
                        id: `${prefix}_wall_z${zIdx}_W`,
                        kind: 'tunnel_wall',
                        x: xStart + halfSpan * 0.5,
                        z: wz,
                        width: halfSpan,
                        height: innerH,
                        depth: wallThick,
                        yOffset: floorY,
                        useAbsoluteY: true,
                        material: materials.tunnelConcrete,
                        surfaceType: 'concrete'
                    });
                    // 東段側牆
                    this._addStructuralBox({
                        id: `${prefix}_wall_z${zIdx}_E`,
                        kind: 'tunnel_wall',
                        x: xEnd - halfSpan * 0.5,
                        z: wz,
                        width: halfSpan,
                        height: innerH,
                        depth: wallThick,
                        yOffset: floorY,
                        useAbsoluteY: true,
                        material: materials.tunnelConcrete,
                        surfaceType: 'concrete'
                    });
                });

                // 定期配置隧道照明燈條（每隔 24 單位）
                for (let lx = xStart + 16; lx <= xEnd - 16; lx += 24) {
                    lightTransforms.push({ x: lx, y: ceilY - 0.12, z: tz, rotY: Math.PI * 0.5 });
                }

                // 東側與西側地表掩體入口（含重型混凝土門框與連接地表的可步行斜坡階梯）
                this._buildBunkerSurfacePortal(`${prefix}_portal_east`, xEnd, tz, 1, floorY, ceilY, innerW, materials);
                this._buildBunkerSurfacePortal(`${prefix}_portal_west`, xStart, tz, -1, floorY, ceilY, innerW, materials);
            }

            // 2. 南北向地下主幹聯絡隧道（X = -520, Z ∈ [-480, +480]，串聯三條東西隧道）
            const spineX = hm.tunnelSpineX; // -520
            const spineMinZ = hm.tunnelZLines[0]; // -480
            const spineMaxZ = hm.tunnelZLines[hm.tunnelZLines.length - 1]; // +480
            const spineSpanZ = spineMaxZ - spineMinZ; // 960

            this._addStructuralBox({
                id: 'underground_tunnel_spine_floor',
                kind: 'tunnel_floor',
                x: spineX,
                z: 0,
                width: innerW + wallThick * 2,
                height: slabThick,
                depth: spineSpanZ,
                yOffset: floorY - slabThick,
                useAbsoluteY: true,
                material: materials.tunnelConcrete,
                surfaceType: 'concrete'
            });

            this._addStructuralBox({
                id: 'underground_tunnel_spine_ceiling',
                kind: 'tunnel_ceiling',
                x: spineX,
                z: 0,
                width: innerW + wallThick * 2,
                height: slabThick,
                depth: spineSpanZ - innerW,
                yOffset: ceilY,
                useAbsoluteY: true,
                material: materials.tunnelConcrete,
                surfaceType: 'concrete'
            });

            // 南北主幹隧道東西兩側牆體（分北段 [-480, 0] 與南段 [0, +480]，交會口留空連通）
            const segZLen = 480 - innerW;
            [-240, 240].forEach((segCenterZ, sIdx) => {
                [-1, 1].forEach((dirX, xIdx) => {
                    this._addStructuralBox({
                        id: `underground_tunnel_spine_wall_${sIdx}_${xIdx}`,
                        kind: 'tunnel_wall',
                        x: spineX + dirX * (innerW * 0.5 + wallThick * 0.5),
                        z: segCenterZ,
                        width: wallThick,
                        height: innerH,
                        depth: segZLen,
                        yOffset: floorY,
                        useAbsoluteY: true,
                        material: materials.tunnelConcrete,
                        surfaceType: 'concrete'
                    });
                });

                for (let lz = segCenterZ - 216; lz <= segCenterZ + 216; lz += 24) {
                    lightTransforms.push({ x: spineX, y: ceilY - 0.12, z: lz, rotY: 0 });
                }
            });

            // 批量渲染所有地下隧道琥珀色工業燈條
            if (lightTransforms.length > 0) {
                const instLights = new THREE.InstancedMesh(lightBarGeo, materials.tunnelLightEmissive, lightTransforms.length);
                instLights.name = 'UndergroundTunnelLightStrips_Instanced';
                const dummy = new THREE.Object3D();
                for (let i = 0; i < lightTransforms.length; i++) {
                    const lt = lightTransforms[i];
                    dummy.position.set(lt.x, lt.y, lt.z);
                    dummy.rotation.set(0, lt.rotY, 0);
                    dummy.updateMatrix();
                    instLights.setMatrixAt(i, dummy.matrix);
                }
                instLights.instanceMatrix.needsUpdate = true;
                this.rootGroup.add(instLights);
            }
        }

        /**
         * 建構地下隧道地表掩體入口（混凝土擋土側牆＋重型入口門楣＋直通地表的斜坡階梯）
         */
        _buildBunkerSurfacePortal(prefix, portalX, portalZ, outwardDirX, floorY, ceilY, innerW, materials) {
            const rampLen = 18.0;
            const outerX = portalX + outwardDirX * rampLen;
            const wallThick = 0.9;
            const wallTopY = 2.6;

            // 地表入口重型混凝土門楣（形成鮮明的軍事掩體地標）
            this._addStructuralBox({
                id: prefix + '_hood_lintel',
                kind: 'bunker_portal',
                x: portalX + outwardDirX * 1.2,
                z: portalZ,
                width: 2.6,
                height: wallTopY - ceilY,
                depth: innerW + wallThick * 2 + 1.2,
                yOffset: ceilY,
                useAbsoluteY: true,
                material: materials.darkConcrete,
                surfaceType: 'concrete'
            });

            // 斜坡通道南北兩側混凝土擋土護牆
            [-1, 1].forEach((dirZ, idx) => {
                this._addStructuralBox({
                    id: prefix + '_retaining_wall_' + idx,
                    kind: 'bunker_retaining_wall',
                    x: (portalX + outerX) * 0.5,
                    z: portalZ + dirZ * (innerW * 0.5 + wallThick * 0.5),
                    width: rampLen + 2.0,
                    height: wallTopY - floorY,
                    depth: wallThick,
                    yOffset: floorY,
                    useAbsoluteY: true,
                    material: materials.concrete,
                    surfaceType: 'concrete'
                });
            });

            // 連接地表（y = 0）與地下隧道地板（y = -5.6）的筆直斜坡階梯
            this._addWalkableRampStairs({
                id: prefix + '_descent_ramp',
                startX: outerX,
                endX: portalX,
                startZ: portalZ,
                endZ: portalZ,
                startY: 0,
                endY: floorY,
                width: innerW - 0.2,
                steps: 14,
                material: materials.darkConcrete,
                surfaceType: 'concrete'
            });
        }

        /**
         * 建構西側丘陵地表幾何掩體防線（混凝土防撞墩、戰術沙包牆、廢棄油罐）
         */
        _buildWestSurfaceGeometricCover(materials) {
            const THREE = global.THREE;
            const hm = this.westHeightmap;

            const bollardMatrices = [];
            const sandbagMatrices = [];
            const horizTankMatrices = [];
            const vertTankMatrices = [];
            const dummy = new THREE.Object3D();

            // 沿西側山脊防線（X = -255 至 -910，Z = -880 至 +880）佈置多層幾何掩體
            const defenseLinesX = [-258, -345, -435, -565, -665, -795, -895];
            let coverSeq = 0;

            for (let lxIdx = 0; lxIdx < defenseLinesX.length; lxIdx++) {
                const baseX = defenseLinesX[lxIdx];

                for (let z = -880; z <= 880; z += 36) {
                    // 避開地下隧道地表入口通道（Z = -480, 0, +480 附近）
                    let nearPortal = false;
                    for (let t = 0; t < hm.tunnelZLines.length; t++) {
                        if (Math.abs(z - hm.tunnelZLines[t]) < 15) {
                            nearPortal = true;
                            break;
                        }
                    }
                    if (nearPortal) continue;

                    const pattern = hash2D(lxIdx, z, 901);
                    const jitterX = (hash2D(lxIdx, z, 902) - 0.5) * 14;
                    const cx = baseX + jitterX;

                    if (pattern < 0.36) {
                        // 1. 混凝土防撞墩陣列（每組 4 根圓柱防撞墩橫向排開）
                        for (let b = 0; b < 4; b++) {
                            const bz = z + (b - 1.5) * 2.1;
                            const gy = hm.sampleHeight(cx, bz);
                            dummy.position.set(cx, gy + 0.68, bz);
                            dummy.rotation.set(0, 0, 0);
                            dummy.scale.set(1, 1, 1);
                            dummy.updateMatrix();
                            bollardMatrices.push(dummy.matrix.clone());

                            this._registerLogicalCollider({
                                id: 'west_bollard_' + (coverSeq++),
                                kind: 'concrete_bollard',
                                x: cx,
                                z: bz,
                                width: 0.96,
                                height: 1.4,
                                depth: 0.96,
                                baseY: gy - 0.05,
                                surfaceType: 'concrete',
                                blocksMovement: true,
                                blocksBullets: true
                            });
                        }
                    } else if (pattern < 0.72) {
                        // 2. 戰術沙包牆掩體（L 型或弧形半身掩體陣地）
                        const gy = hm.sampleHeight(cx, z);
                        const rotY = (hash2D(lxIdx, z, 903) - 0.5) * 0.45;
                        dummy.position.set(cx, gy + 0.58, z);
                        dummy.rotation.set(0, rotY, 0);
                        dummy.scale.set(1, 1, 1);
                        dummy.updateMatrix();
                        sandbagMatrices.push(dummy.matrix.clone());

                        this._registerLogicalCollider({
                            id: 'west_sandbag_' + (coverSeq++),
                            kind: 'sandbag_wall',
                            x: cx,
                            z: z,
                            width: 1.1,
                            height: 1.2,
                            depth: 5.4,
                            baseY: gy - 0.05,
                            rotY: rotY,
                            surfaceType: 'sandbag',
                            blocksMovement: true,
                            blocksBullets: true
                        });
                    } else {
                        // 3. 廢棄工業油罐（臥式或立式大型鋼製圓柱體重型掩體）
                        const gy = hm.sampleHeight(cx, z);
                        const isVertical = hash2D(lxIdx, z, 904) > 0.55;
                        if (isVertical) {
                            dummy.position.set(cx, gy + 3.2, z);
                            dummy.rotation.set(0, 0, 0);
                            dummy.scale.set(1, 1, 1);
                            dummy.updateMatrix();
                            vertTankMatrices.push(dummy.matrix.clone());

                            this._registerLogicalCollider({
                                id: 'west_vert_tank_' + (coverSeq++),
                                kind: 'abandoned_fuel_tank',
                                x: cx,
                                z: z,
                                width: 4.4,
                                height: 6.5,
                                depth: 4.4,
                                baseY: gy - 0.1,
                                surfaceType: 'steel',
                                blocksMovement: true,
                                blocksBullets: true
                            });
                        } else {
                            const rotY = (hash2D(lxIdx, z, 905) - 0.5) * 0.5;
                            dummy.position.set(cx, gy + 1.95, z);
                            dummy.rotation.set(0, rotY, 0);
                            dummy.scale.set(1, 1, 1);
                            dummy.updateMatrix();
                            horizTankMatrices.push(dummy.matrix.clone());

                            this._registerLogicalCollider({
                                id: 'west_horiz_tank_' + (coverSeq++),
                                kind: 'abandoned_fuel_tank',
                                x: cx,
                                z: z,
                                width: 4.0,
                                height: 3.9,
                                depth: 7.8,
                                baseY: gy - 0.1,
                                rotY: rotY,
                                surfaceType: 'steel',
                                blocksMovement: true,
                                blocksBullets: true
                            });
                        }
                    }
                }
            }

            // 批量渲染混凝土防撞墩（CylinderGeometry InstancedMesh）
            if (bollardMatrices.length > 0) {
                const bollardGeo = new THREE.CylinderGeometry(0.45, 0.48, 1.4, 10);
                this._disposables.push(bollardGeo);
                const instBollards = new THREE.InstancedMesh(bollardGeo, materials.concrete, bollardMatrices.length);
                instBollards.name = 'WestConcreteBollards_Instanced';
                instBollards.castShadow = true;
                instBollards.receiveShadow = true;
                for (let i = 0; i < bollardMatrices.length; i++) {
                    instBollards.setMatrixAt(i, bollardMatrices[i]);
                }
                instBollards.instanceMatrix.needsUpdate = true;
                this.rootGroup.add(instBollards);
            }

            // 批量渲染戰術沙包牆（倒角多面體低多邊形沙包牆 InstancedMesh）
            if (sandbagMatrices.length > 0) {
                const sandbagGeo = new THREE.CylinderGeometry(0.55, 0.68, 5.4, 6);
                sandbagGeo.rotateX(Math.PI * 0.5);
                sandbagGeo.scale(1.0, 0.95, 1.0);
                this._disposables.push(sandbagGeo);
                const instSandbags = new THREE.InstancedMesh(sandbagGeo, materials.sandbagMat, sandbagMatrices.length);
                instSandbags.name = 'WestTacticalSandbagWalls_Instanced';
                instSandbags.castShadow = true;
                instSandbags.receiveShadow = true;
                for (let i = 0; i < sandbagMatrices.length; i++) {
                    instSandbags.setMatrixAt(i, sandbagMatrices[i]);
                }
                instSandbags.instanceMatrix.needsUpdate = true;
                this.rootGroup.add(instSandbags);
            }

            // 批量渲染臥式與立式廢棄油罐（CylinderGeometry InstancedMesh）
            if (horizTankMatrices.length > 0) {
                const hTankGeo = new THREE.CylinderGeometry(1.95, 1.95, 7.8, 12);
                hTankGeo.rotateX(Math.PI * 0.5);
                this._disposables.push(hTankGeo);
                const instHTanks = new THREE.InstancedMesh(hTankGeo, materials.rustedTankMat, horizTankMatrices.length);
                instHTanks.name = 'WestAbandonedHorizTanks_Instanced';
                instHTanks.castShadow = true;
                instHTanks.receiveShadow = true;
                for (let i = 0; i < horizTankMatrices.length; i++) {
                    instHTanks.setMatrixAt(i, horizTankMatrices[i]);
                }
                instHTanks.instanceMatrix.needsUpdate = true;
                this.rootGroup.add(instHTanks);
            }

            if (vertTankMatrices.length > 0) {
                const vTankGeo = new THREE.CylinderGeometry(2.2, 2.2, 6.5, 12);
                this._disposables.push(vTankGeo);
                const instVTanks = new THREE.InstancedMesh(vTankGeo, materials.rustedTankMat, vertTankMatrices.length);
                instVTanks.name = 'WestAbandonedVertTanks_Instanced';
                instVTanks.castShadow = true;
                instVTanks.receiveShadow = true;
                for (let i = 0; i < vertTankMatrices.length; i++) {
                    instVTanks.setMatrixAt(i, vertTankMatrices[i]);
                }
                instVTanks.instanceMatrix.needsUpdate = true;
                this.rootGroup.add(instVTanks);
            }
        }

        // ====================================================================
        // 10. 完整保留：室內射擊靶場（firing_range）與經典殘破街道（warzone_ruined_street_legacy）
        // ====================================================================

        _buildWarzoneRuinedStreet() {
            const THREE = global.THREE;
            this.buildings = [];
            this.spatialGrid.clear();

            const ruinTex = createRuinedConcreteTexture(THREE, this._disposables);
            const wallTex = createIndustrialWallTexture(THREE, this._disposables);

            const concreteMat = new THREE.MeshStandardMaterial({
                color: 0x6b7179,
                map: ruinTex,
                roughness: 0.88,
                metalness: 0.08
            });

            const darkRubbleMat = new THREE.MeshStandardMaterial({
                color: 0x3f4348,
                map: wallTex,
                roughness: 0.92,
                metalness: 0.14
            });

            const rebarMat = new THREE.MeshStandardMaterial({
                color: 0x5a3828,
                roughness: 0.72,
                metalness: 0.75
            });

            const darkWindowMat = new THREE.MeshStandardMaterial({
                color: 0x121518,
                roughness: 0.35,
                metalness: 0.4
            });

            this._disposables.push(concreteMat, darkRubbleMat, rebarMat, darkWindowMat);

            const rebarGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.05, 6);
            const rubbleGeo = new THREE.DodecahedronGeometry(0.45, 0);
            const windowGeo = new THREE.BoxGeometry(1.35, 1.1, 0.25);
            this._disposables.push(rebarGeo, rubbleGeo, windowGeo);

            for (let i = 0; i < WARZONE_STREET_BUILDINGS.length; i++) {
                const def = WARZONE_STREET_BUILDINGS[i];
                const groundY = this._getGroundHeight(def.x, def.z);
                const baseY = groundY - 0.06;

                const group = new THREE.Group();
                group.name = def.id;
                group.position.set(def.x, baseY, def.z);
                group.rotation.y = def.rotationY || 0;

                const bodyGeo = new THREE.BoxGeometry(def.width, def.height, def.depth);
                this._disposables.push(bodyGeo);
                const bodyMesh = new THREE.Mesh(bodyGeo, concreteMat);
                bodyMesh.position.set(0, def.height * 0.5, 0);
                bodyMesh.castShadow = true;
                bodyMesh.receiveShadow = true;
                group.add(bodyMesh);

                if (def.kind === 'ruined_building') {
                    const rows = Math.max(1, Math.floor((def.height - 1.5) / 2.4));
                    const cols = Math.max(1, Math.floor((def.depth - 2.0) / 3.0));
                    const facingSign = def.x < 0 ? 1 : -1;

                    for (let r = 0; r < rows; r++) {
                        for (let c = 0; c < cols; c++) {
                            if ((r + c) % 3 === 0) continue;
                            const winMesh = new THREE.Mesh(windowGeo, darkWindowMat);
                            winMesh.rotation.y = Math.PI * 0.5;
                            winMesh.position.set(
                                facingSign * (def.width * 0.5 + 0.04),
                                1.9 + r * 2.3,
                                -def.depth * 0.35 + c * 2.8
                            );
                            group.add(winMesh);
                        }
                    }
                }

                if (def.damagedTop) {
                    const rubbleCount = def.kind === 'barricade' ? 3 : 6;
                    for (let k = 0; k < rubbleCount; k++) {
                        const rx = (((k * 37 + i * 13) % 100) / 100 - 0.5) * (def.width * 0.72);
                        const rz = (((k * 53 + i * 29) % 100) / 100 - 0.5) * (def.depth * 0.72);

                        const piece = new THREE.Mesh(rubbleGeo, darkRubbleMat);
                        const sc = 0.65 + ((k + i) % 4) * 0.25;
                        piece.scale.set(sc, sc * 0.75, sc);
                        piece.position.set(rx, def.height + 0.14, rz);
                        piece.rotation.set(k * 0.5, k * 0.9, k * 0.3);
                        piece.castShadow = true;
                        group.add(piece);
                    }
                }

                if (def.hasRebar) {
                    const barCount = def.kind === 'barricade' ? 2 : 5;
                    for (let b = 0; b < barCount; b++) {
                        const bx = (((b * 47 + i * 17) % 100) / 100 - 0.5) * (def.width * 0.65);
                        const bz = (((b * 61 + i * 23) % 100) / 100 - 0.5) * (def.depth * 0.65);
                        const bar = new THREE.Mesh(rebarGeo, rebarMat);
                        bar.position.set(bx, def.height + 0.35, bz);
                        bar.rotation.set(
                            (((b + i) % 3) - 1) * 0.22,
                            b * 0.7,
                            (((b * 2 + i) % 3) - 1) * 0.24
                        );
                        group.add(bar);
                    }
                }

                this.rootGroup.add(group);

                const aabb = computeRotatedAABB(
                    def.x,
                    baseY,
                    def.z,
                    def.width,
                    def.height,
                    def.depth,
                    def.rotationY || 0,
                    0
                );

                const entry = {
                    id: def.id,
                    kind: def.kind,
                    position: { x: def.x, y: baseY, z: def.z },
                    height: def.height,
                    surfaceType: def.surfaceType || 'concrete',
                    blocksMovement: true,
                    blocksBullets: true,
                    aabb: aabb,
                    group: group
                };
                this.buildings.push(entry);
                this.spatialGrid.insert(entry);
            }
        }

        /**
         * 室內射擊靶場（firing_range）—— 100% 完整保留所有結構、隔音錐、靶道防彈隔間與天花擋彈板
         */
        _buildIndoorRangeStructure() {
            const THREE = global.THREE;
            this.buildings = [];
            this.spatialGrid.clear();

            const foamTex = createAcousticFoamTexture(THREE, this._disposables);
            const wallTex = createIndustrialWallTexture(THREE, this._disposables);

            const outerWallMat = new THREE.MeshStandardMaterial({
                color: 0x22262c,
                map: wallTex,
                roughness: 0.68,
                metalness: 0.35
            });

            const acousticFoamMat = new THREE.MeshStandardMaterial({
                color: 0x3a3f46,
                map: foamTex,
                roughness: 0.92,
                metalness: 0.05
            });

            const pyramidTipMat = new THREE.MeshStandardMaterial({
                color: 0x4b5159,
                roughness: 0.88,
                metalness: 0.08
            });

            const armorSteelMat = new THREE.MeshStandardMaterial({
                color: 0x181b1f,
                roughness: 0.36,
                metalness: 0.88
            });

            const bulletGlassMat = new THREE.MeshPhysicalMaterial({
                color: 0x8fb5c2,
                transparent: true,
                opacity: 0.24,
                roughness: 0.08,
                metalness: 0.05,
                reflectivity: 0.9,
                depthWrite: false
            });

            const ductMat = new THREE.MeshStandardMaterial({
                color: 0x464d56,
                roughness: 0.44,
                metalness: 0.82
            });

            const baffleMat = new THREE.MeshStandardMaterial({
                color: 0x2b3037,
                roughness: 0.42,
                metalness: 0.84
            });

            const redBeaconMat = new THREE.MeshBasicMaterial({
                color: 0xff1e26
            });

            this._disposables.push(
                outerWallMat,
                acousticFoamMat,
                pyramidTipMat,
                armorSteelMat,
                bulletGlassMat,
                ductMat,
                baffleMat,
                redBeaconMat
            );

            const hw = RANGE_DIMENSIONS.halfWidth;
            const wh = RANGE_DIMENSIONS.wallHeight;
            const frontZ = RANGE_DIMENSIONS.frontZ;
            const backZ = RANGE_DIMENSIONS.backZ;
            const rangeLength = frontZ - backZ;
            const centerZ = (frontZ + backZ) * 0.5;

            this._addStructuralBox({
                id: 'range_wall_west',
                kind: 'wall',
                x: -hw,
                z: centerZ,
                width: 0.6,
                height: wh,
                depth: rangeLength + 1.2,
                material: outerWallMat,
                surfaceType: 'concrete'
            });

            this._addStructuralBox({
                id: 'range_wall_east',
                kind: 'wall',
                x: hw,
                z: centerZ,
                width: 0.6,
                height: wh,
                depth: rangeLength + 1.2,
                material: outerWallMat,
                surfaceType: 'concrete'
            });

            this._addStructuralBox({
                id: 'range_backstop_wall',
                kind: 'backstop',
                x: 0,
                z: backZ,
                width: hw * 2,
                height: wh,
                depth: 1.2,
                material: armorSteelMat,
                surfaceType: 'steel'
            });

            this._addStructuralBox({
                id: 'range_rear_wall',
                kind: 'wall',
                x: 0,
                z: frontZ + 4.5,
                width: hw * 2 + 1.2,
                height: wh,
                depth: 0.6,
                material: outerWallMat,
                surfaceType: 'concrete'
            });

            this._addStructuralBox({
                id: 'range_ceiling_slab',
                kind: 'ceiling',
                x: 0,
                z: centerZ,
                width: hw * 2 + 1.2,
                height: 0.5,
                depth: rangeLength + 6.0,
                yOffset: wh,
                material: outerWallMat,
                castShadow: false,
                blocksMovement: false
            });

            const foamSegCount = 12;
            const segDepth = (rangeLength - 4.0) / foamSegCount;
            const pyramidGeo = new THREE.ConeGeometry(0.36, 0.28, 4);
            pyramidGeo.rotateY(Math.PI * 0.25);
            this._disposables.push(pyramidGeo);

            for (let i = 0; i < foamSegCount; i++) {
                const zPos = backZ + 2.5 + (i + 0.5) * segDepth;

                this._addStructuralBox({
                    id: 'acoustic_panel_w_' + i,
                    kind: 'acoustic_wall',
                    x: -hw + 0.42,
                    z: zPos,
                    width: 0.24,
                    height: 3.6,
                    depth: segDepth - 0.06,
                    yOffset: 0.8,
                    material: acousticFoamMat,
                    surfaceType: 'foam',
                    blocksMovement: false
                });

                this._addStructuralBox({
                    id: 'acoustic_panel_e_' + i,
                    kind: 'acoustic_wall',
                    x: hw - 0.42,
                    z: zPos,
                    width: 0.24,
                    height: 3.6,
                    depth: segDepth - 0.06,
                    yOffset: 0.8,
                    material: acousticFoamMat,
                    surfaceType: 'foam',
                    blocksMovement: false
                });

                for (let py = 0; py < 4; py++) {
                    const yCone = 1.35 + py * 0.82;

                    const westCone = new THREE.Mesh(pyramidGeo, pyramidTipMat);
                    westCone.rotation.z = -Math.PI * 0.5;
                    westCone.position.set(-hw + 0.64, yCone, zPos);
                    this.rootGroup.add(westCone);

                    const eastCone = new THREE.Mesh(pyramidGeo, pyramidTipMat);
                    eastCone.rotation.z = Math.PI * 0.5;
                    eastCone.position.set(hw - 0.64, yCone, zPos);
                    this.rootGroup.add(eastCone);
                }
            }

            const dividerX = [-8.8, -4.4, 0.0, 4.4, 8.8];
            for (let i = 0; i < dividerX.length; i++) {
                const dx = dividerX[i];

                this._addStructuralBox({
                    id: 'booth_armor_lower_' + i,
                    kind: 'booth_divider',
                    x: dx,
                    z: 8.4,
                    width: 0.16,
                    height: 1.25,
                    depth: 2.3,
                    material: armorSteelMat,
                    surfaceType: 'steel'
                });

                this._addStructuralBox({
                    id: 'booth_armor_post_' + i,
                    kind: 'booth_divider',
                    x: dx,
                    z: 7.35,
                    width: 0.18,
                    height: 2.45,
                    depth: 0.22,
                    material: armorSteelMat,
                    surfaceType: 'steel'
                });

                this._addStructuralBox({
                    id: 'booth_glass_upper_' + i,
                    kind: 'booth_glass',
                    x: dx,
                    z: 8.4,
                    width: 0.05,
                    height: 1.15,
                    depth: 2.1,
                    yOffset: 1.25,
                    material: bulletGlassMat,
                    surfaceType: 'glass',
                    castShadow: false,
                    blocksBullets: false
                });
            }

            const ductX = [-5.5, 5.5];
            for (let d = 0; d < ductX.length; d++) {
                this._addStructuralBox({
                    id: 'ceiling_vent_duct_' + d,
                    kind: 'vent_duct',
                    x: ductX[d],
                    z: centerZ,
                    width: 1.15,
                    height: 0.68,
                    depth: rangeLength - 2.0,
                    yOffset: wh - 0.72,
                    material: ductMat,
                    surfaceType: 'metal',
                    blocksMovement: false,
                    blocksBullets: false
                });
            }

            const baffleZList = [-36.0, -25.0, -14.0, -3.0];
            for (let b = 0; b < baffleZList.length; b++) {
                this._addStructuralBox({
                    id: 'ceiling_ricochet_baffle_' + b,
                    kind: 'baffle',
                    x: 0,
                    z: baffleZList[b],
                    width: hw * 2 - 1.2,
                    height: 0.14,
                    depth: 1.35,
                    yOffset: wh - 1.25,
                    rotX: -0.34,
                    material: baffleMat,
                    surfaceType: 'steel',
                    blocksMovement: false
                });
            }

            const beaconPositions = [
                { x: -8.5, y: 4.8, z: backZ + 0.68 },
                { x: 0.0, y: 5.1, z: backZ + 0.68 },
                { x: 8.5, y: 4.8, z: backZ + 0.68 }
            ];
            const beaconGeo = new THREE.BoxGeometry(0.28, 0.12, 0.08);
            this._disposables.push(beaconGeo);

            for (let r = 0; r < beaconPositions.length; r++) {
                const bp = beaconPositions[r];
                const beaconMesh = new THREE.Mesh(beaconGeo, redBeaconMat);
                beaconMesh.name = 'RangeRedSafetyBeacon_' + r;
                beaconMesh.position.set(bp.x, bp.y, bp.z);
                this.rootGroup.add(beaconMesh);
            }
        }

        // ====================================================================
        // 11. 物理碰撞註冊、空間查詢與出生點 API
        // ====================================================================

        _registerColliders() {
            if (!this.physics || typeof this.physics.addBoxCollider !== 'function') {
                return;
            }

            if (typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredColliderIds.length; i++) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];

            for (let i = 0; i < this.buildings.length; i++) {
                const b = this.buildings[i];
                if (!b.blocksMovement && !b.blocksBullets) continue;

                const colId = 'bldg_' + b.id;
                this.physics.addBoxCollider({
                    id: colId,
                    minX: b.aabb.minX,
                    maxX: b.aabb.maxX,
                    minY: b.aabb.minY,
                    maxY: b.aabb.maxY,
                    minZ: b.aabb.minZ,
                    maxZ: b.aabb.maxZ,
                    surfaceType: b.surfaceType,
                    blocksMovement: b.blocksMovement,
                    blocksBullets: b.blocksBullets,
                    isDynamic: false,
                    userData: { buildingId: b.id, kind: b.kind, ramp: b.ramp || null }
                });
                this.registeredColliderIds.push(colId);
            }
        }

        getBuildings() {
            return this.buildings;
        }

        /**
         * 查詢指定半徑範圍內的建築 AABB 碰撞盒（基於 2D 空間雜湊網格，$O(1)$ 複雜度）
         */
        queryCollidersNear(x, z, radius) {
            const r = radius > 0 ? radius : 10;
            return this.spatialGrid.queryAABB(x - r, z - r, x + r, z + r);
        }

        /**
         * 純 JS 快速射線檢測（適用於彈道判定、AI 視線檢測與狙擊測距）
         */
        raycast(origin, direction, maxDistance) {
            return this.spatialGrid.raycast(origin, direction, maxDistance);
        }

        getShootingLanes() {
            return SHOOTING_LANES_X.map((lx, idx) => ({
                laneIndex: idx,
                x: lx,
                z: 8.2,
                y: this._getGroundHeight(lx, 8.2)
            }));
        }

        getPlayerSpawnPoint() {
            if (this.currentMapId === 'firing_range') {
                return { x: 0.0, y: this._getGroundHeight(0.0, 10.2), z: 10.2 };
            }
            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                return { x: 0.0, y: this._getGroundHeight(0.0, 18.0), z: 18.0 };
            }
            // 2000 × 2000 戰場中央主幹道南側戰術部署點（面向北方貨櫃樞紐與高架龍門吊）
            return { x: 0.0, y: 0.05, z: 36.0 };
        }

        getEnemySpawnCandidates() {
            if (this.currentMapId === 'firing_range') {
                const lanes = this.getShootingLanes();
                return lanes.map((l) => ({
                    x: clamp(l.x, -9.5, 9.5),
                    y: this._getGroundHeight(l.x, -22.0),
                    z: -22.0
                }));
            }

            if (this.currentMapId === 'warzone_ruined_street_legacy') {
                const legacySpawns = [
                    { x: -6.2, z: -24.0 },
                    { x: 0.0, z: -26.0 },
                    { x: 6.2, z: -24.0 },
                    { x: -7.5, z: -12.0 },
                    { x: 7.5, z: -12.0 },
                    { x: -5.5, z: 4.0 },
                    { x: 5.5, z: 4.0 },
                    { x: 0.0, z: -18.0 }
                ];
                return legacySpawns.map((pt) => ({
                    x: pt.x,
                    y: this._getGroundHeight(pt.x, pt.z),
                    z: pt.z
                }));
            }

            // 涵蓋三大核心戰術區塊的敵軍部署候選點（中央貨櫃十字交火區、龍門吊狙擊台、東側建築群、西側丘陵防線與地下掩體）
            const battlefieldSpawns = [
                // 中央貨櫃物流樞紐（近距離與中距離交火點）
                { x: -6.0, y: 0, z: -40.0 },
                { x: 6.0,  y: 0, z: -40.0 },
                { x: -64.0, y: 0, z: -80.0 },
                { x: 64.0,  y: 0, z: -80.0 },
                { x: -8.0, y: 0, z: -160.0 },
                { x: 8.0,  y: 0, z: -160.0 },
                { x: 0.0,  y: 0, z: -240.0 },
                { x: -64.0, y: 0, z: 160.0 },
                { x: 64.0,  y: 0, z: 160.0 },
                // 高架龍門吊狙擊平台制高點
                { x: 0.0, y: 13.65, z: 0.0 },
                { x: 0.0, y: 13.65, z: -320.0 },
                // 東側現代階梯式建築群街道與大廳入口
                { x: 240.0, y: 0, z: -45.0 },
                { x: 240.0, y: 0, z: 45.0 },
                { x: 330.0, y: 0, z: -135.0 },
                { x: 420.0, y: 0, z: 135.0 },
                // 西側幾何掩體防線與地下隧道出口
                { x: -250.0, z: -36.0 },
                { x: -250.0, z: 36.0 },
                { x: -345.0, z: -120.0 },
                { x: -345.0, z: 120.0 },
                { x: -520.0, y: -5.55, z: 0.0 } // 地下掩體隧道中央十字交會點
            ];

            return battlefieldSpawns.map((pt) => ({
                x: pt.x,
                y: pt.y !== undefined ? pt.y : this._getGroundHeight(pt.x, pt.z),
                z: pt.z
            }));
        }

        clear() {
            if (this.physics && typeof this.physics.removeColliderById === 'function') {
                for (let i = 0; i < this.registeredColliderIds.length; i++) {
                    this.physics.removeColliderById(this.registeredColliderIds[i]);
                }
            }
            this.registeredColliderIds = [];
            this.spatialGrid.clear();

            for (let i = 0; i < this._disposables.length; i++) {
                const d = this._disposables[i];
                if (d && typeof d.dispose === 'function') {
                    d.dispose();
                }
            }
            this._disposables = [];

            if (this.rootGroup && this.scene) {
                this.scene.remove(this.rootGroup);
            }

            // 還原場景霧效（確保切換回室內靶場時不受大戰場霧效影響）
            if (this._hasAppliedFog && this.scene) {
                this.scene.fog = this._savedSceneFog !== undefined ? this._savedSceneFog : null;
                this._hasAppliedFog = false;
            }

            this.rootGroup = null;
            this.buildings = [];
        }

        dispose() {
            for (let i = 0; i < this._unsubscribers.length; i++) {
                if (typeof this._unsubscribers[i] === 'function') {
                    this._unsubscribers[i]();
                }
            }
            this._unsubscribers = [];
            this.clear();
            this.initialized = false;
        }
    }

    const mapBuildingsInstance = new MapBuildings();

    const moduleExport = {
        MapBuildingsClass: MapBuildings,
        instance: mapBuildingsInstance,
        BATTLEFIELD_BOUNDS: BATTLEFIELD_BOUNDS,
        CONTAINER_SPECS: CONTAINER_SPECS,
        CONTAINER_PALETTE: CONTAINER_PALETTE,
        WARZONE_STREET_BUILDINGS: WARZONE_STREET_BUILDINGS,
        RANGE_DIMENSIONS: RANGE_DIMENSIONS,
        SHOOTING_LANES_X: SHOOTING_LANES_X
    };

    TacticalWarfare.MapBuildings = mapBuildingsInstance;
    TacticalWarfare.registerModule('10_map_buildings', moduleExport);
})(window);
