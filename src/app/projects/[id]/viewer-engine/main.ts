import * as THREE from "three";
import * as OBC from "@thatopen/components";
import * as BUI from "@thatopen/ui";
import Stats from "stats.js";
import * as FRAGS from "@thatopen/fragments";
import QRCode from 'qrcode';
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Views2DManager } from './views2d';
import { localId } from "three/src/nodes/TSL.js";
import { getBrowserApiBase } from '../../../../config/browserApi';
import { canonicalBimsfMark, collapseMembersToPanels, extractPanelMark, isFoundationMark } from '../../../../utils/panelMark';
import { resolveQrPanelLabel } from '../../../../utils/qrPanelLabel';

/** Stainless steel albedo used for BIMSF Structure selection (darker so it reads on white bg) */
const BIMSF_STAINLESS_COLOR = "#7A848E";
const BIMSF_STAINLESS_ID = "bimsf-stainless";

// API Configuration - must be defined before any functions that use it
const API_BASE_URL = getBrowserApiBase();

// Custom Error Types for better error handling
export class ProjectNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProjectNotFoundError';
  }
}

export class NetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NetworkError';
  }
}

export class ModelLoadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelLoadError';
  }
}

export class WebGLError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebGLError';
  }
}

/* MD
  ### 🌎 Setting up a Simple Scene
  To get started, let's set up a basic ThreeJS scene. This will serve as the foundation for our application and allow us to visualize the 3D models effectively:
*/

export async function initializeViewer(containerId: string = "container") {
  console.log('🚀 Starting That Open Engine viewer initialization...');

  // Verify container exists
  const container = document.getElementById(containerId);
  if (!container) {
    throw new Error(`Container element with ID "${containerId}" not found`);
  }

  console.log('✅ Container found:', container);

  const components = new OBC.Components();

  const worlds = components.get(OBC.Worlds);
  const world = worlds.create<
    OBC.SimpleScene,
    OBC.OrthoPerspectiveCamera,
    OBC.SimpleRenderer
  >();

  world.scene = new OBC.SimpleScene(components);
  world.scene.setup();
  world.scene.three.background = null;

  // Memory optimization: Reduce matrix calculations
  world.scene.three.matrixAutoUpdate = false;

  world.renderer = new OBC.SimpleRenderer(components, container);

  // Memory optimization: Configure renderer for lower memory usage
  const renderer = world.renderer.three;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5)); // Limit pixel ratio
  // Needed for MeshStandardMaterial metals to show specular highlights
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  // Studio environment so stainless steel can reflect (flat materials can't shine)
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    world.scene.three.environment = envTex;
    pmrem.dispose();
    console.log("✅ Studio environment map ready (metal reflections)");
  } catch (envErr) {
    console.warn("⚠️ Could not create RoomEnvironment for metals:", envErr);
  }

  world.camera = new OBC.OrthoPerspectiveCamera(components);
  await world.camera.controls.setLookAt(50, 30, 50, 0, 0, 0);

  components.init();

  // const grids = components.get(OBC.Grids);
  // const grid = grids.create(world);

  /* MD
    ### 🛠️ Setting Up Fragments
    Now, let's configure the Fragments library core. This will allow us to load models effortlessly and start manipulating them with ease:
  */

  // Pin the worker to the installed @thatopen/fragments 3.2.0 build.
  // The live GitHub worker can be newer and silently break highlight().
  const workerRes = await fetch("/fragments/worker-3.2.0.mjs", { cache: "force-cache" });
  if (!workerRes.ok) {
    throw new Error(`Fragments 3.2.0 worker missing (${workerRes.status})`);
  }
  // LOD tuning: the stock worker draws any element whose cross-section is under 4 px on screen as a
  // 2 px line, so pipes, conduits and studs turn into hairlines unless you zoom right in. Drop that
  // threshold to 1.5 px so services keep their real diameter and colour at building-scale zoom.
  const workerSource = (await workerRes.text()).replace(
    "smallScreenSize:2,mediumScreenSize:4,",
    "smallScreenSize:1,mediumScreenSize:1.5,"
  );
  const workerBlob = new Blob([workerSource], { type: "text/javascript" });
  const workerFile = new File([workerBlob], "worker-3.2.0.mjs", {
    type: "text/javascript",
  });
  const workerUrl = URL.createObjectURL(workerFile);
  const fragments = new FRAGS.FragmentsModels(workerUrl);
  console.log("🧩 Fragments worker pinned to 3.2.0");

  // Keep thin MEP (pipes/conduits) visible farther out.
  // ThatOpen LOD: graphicQuality = -1.5 * graphicsQuality + 2
  // Higher graphicsQuality → lower screen-size cull threshold for small objects.
  // 0.75 is a good balance for large models; MEP models bump to ~1.0 below.
  fragments.settings.graphicsQuality = 0.75;
  // Slightly more frequent visual refresh so zoom does not leave stale culled tiles
  fragments.settings.maxUpdateRate = 32;

  // Upgrade BIMSF Structure highlight materials to realistic stainless steel (PBR)
  fragments.models.materials.list.onItemSet.add(({ key: id, value: material }: any) => {
    try {
      if (!material) return;
      if (material.isLodMaterial) return;
      if (material.userData?.isBimsfStainless) return;

      const custom =
        material.userData?.customId ||
        material.customId ||
        material.userData?.originalCustomId;
      const target = new THREE.Color(BIMSF_STAINLESS_COLOR);
      const c = material.color as THREE.Color | undefined;
      const colorMatch =
        !!c &&
        Math.abs(c.r - target.r) < 0.03 &&
        Math.abs(c.g - target.g) < 0.03 &&
        Math.abs(c.b - target.b) < 0.03;

      if (custom !== BIMSF_STAINLESS_ID && !colorMatch) return;

      const stainless = new THREE.MeshStandardMaterial({
        color: target.clone(),
        metalness: 1.0,
        roughness: 0.28,
        envMapIntensity: 1.35,
        side: THREE.DoubleSide,
        transparent: !!material.transparent,
        opacity: typeof material.opacity === "number" ? material.opacity : 1,
        depthTest: material.depthTest !== false,
      }) as any;
      stainless.userData = {
        ...(material.userData || {}),
        isBimsfStainless: true,
        customId: BIMSF_STAINLESS_ID,
      };
      stainless.polygonOffset = true;
      stainless.polygonOffsetFactor = 1;
      stainless.polygonOffsetUnits = 1;
      fragments.models.materials.list.set(id, stainless);
    } catch {
      /* ignore material upgrade failures */
    }
  });

  // Initialize OBC FragmentsManager for 2D Views (IFC storey detection)
  const obcFragments = components.get(OBC.FragmentsManager);
  try {
    // Use the same-origin blob worker for OBC manager to avoid cross-origin Worker errors
    obcFragments.init(workerUrl);

    // Keep OBC fragments core updated with camera changes
    world.camera.controls.addEventListener("rest", () => {
      try { obcFragments.core.update(true); } catch { }
    });

    world.onCameraChanged.add((camera: any) => {
      try {
        for (const [, model] of (obcFragments as any).list || []) {
          try { model.useCamera(camera.three); } catch { }
        }
        obcFragments.core.update(true);
      } catch { }
    });

    // Ensure newly registered OBC models use the active camera and are present in the scene (hidden by default)
    obcFragments.list.onItemSet.add(({ value: model }: any) => {
      try {
        model.useCamera(world.camera.three);
        if (model.object && !world.scene.three.children.includes(model.object)) {
          model.object.visible = false; // hidden until plan mode is active
          world.scene.three.add(model.object);
        }
        obcFragments.core.update(true);
      } catch { }
    });

    console.log('✅ OBC.FragmentsManager initialized for 2D views');
  } catch (e) {
    console.warn('⚠️ Could not initialize OBC.FragmentsManager. 2D Views from storeys may be unavailable.', e);
  }

  // Memory optimization: Throttle fragment updates during camera motion.
  // Updating only on "rest" made small MEP members stay culled until zoom stopped.
  let updateTimeout: ReturnType<typeof setTimeout> | null = null;
  let lastLiveUpdate = 0;
  const LIVE_UPDATE_MS = 80;

  const scheduleFragmentsUpdate = (force = false) => {
    const now = performance.now();
    if (force || now - lastLiveUpdate >= LIVE_UPDATE_MS) {
      lastLiveUpdate = now;
      fragments.update(force);
      return;
    }
    if (updateTimeout) clearTimeout(updateTimeout);
    updateTimeout = setTimeout(() => {
      lastLiveUpdate = performance.now();
      fragments.update(true);
      updateTimeout = null;
    }, LIVE_UPDATE_MS);
  };

  world.camera.controls.addEventListener("update", () => {
    scheduleFragmentsUpdate(false);
  });
  world.camera.controls.addEventListener("rest", () => {
    scheduleFragmentsUpdate(true);
  });

  /** Raise LOD quality for a model; MEP gets max so pipes survive zoom-out. */
  const applyLodVisibilityTuning = (model: FRAGS.FragmentsModel, categoryHint?: string) => {
    const cat = (categoryHint || '').toLowerCase();
    const isMep =
      cat.includes('mep') ||
      cat.includes('electr') ||
      cat.includes('plumb') ||
      cat.includes('hvac') ||
      cat.includes('pipe');
    // 1.0 → graphicQuality factor 0.5 (pipes culled only when ~2px); default 0 was ~8px
    model.graphicsQuality = isMep ? 1 : 0.75;
  };

  // Once a model is available in the list, we can tell what camera to use
  // in order to perform the culling and LOD operations.
  // Also, we add the model to the 3D scene.
  fragments.models.list.onItemSet.add(({ value: model }) => {
    model.useCamera(world.camera.three);
    applyLodVisibilityTuning(model);

    // Performance optimization: Simplify materials for large models
    model.object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.frustumCulled = true;
        if (child.geometry) {
          child.geometry.computeBoundingSphere();
          child.geometry.computeBoundingBox();
        }
      }
    });

    world.scene.three.add(model.object);
    // At the end, you tell fragments to update so the model can be seen given
    // the initial camera position
    fragments.update(true);
  });

  /* MD
    ### 📂 Loading a Fragments Model
    With the core setup complete, it's time to load a Fragments model into our scene. Fragments are optimized for fast loading and rendering, making them ideal for large-scale 3D models.
  */

  // Get project ID from URL
  const urlParams = new URLSearchParams(window.location.search);
  const projectIdFromUrl = window.location.pathname.split('/')[2]; // /projects/[id]/viewer
  const modelIdFromUrl = urlParams.get('model');

  console.log('📍 Project ID from URL:', projectIdFromUrl);
  console.log('📍 Model ID from URL:', modelIdFromUrl);

  const models: Map<string, FRAGS.FragmentsModel> = new Map();
  /** modelId → discipline (from publish category / filename) */
  type DisciplineKey = 'mep' | 'structure' | 'architecture';
  const modelDisciplineById = new Map<string, DisciplineKey>();
  /** modelId → Map(localId → hex color) for re-applying after selection resets */
  const revitColorByModel = new Map<string, Map<number, string>>();
  const disciplineVisible: Record<DisciplineKey, boolean> = {
    mep: true,
    structure: true,
    architecture: true,
  };
  let allModelsLoaded = false;
  /** Hide layers by discipline — reset on model dispose / view reset */
  let hideLayerState = {
    sheathing: false,
    walls: false,
    floors: false,
    acp: false,
    doorsWindows: false,
  };
  const hideLayerIds: {
    sheathing: Map<string, number[]> | null;
    walls: Map<string, number[]> | null;
    floors: Map<string, number[]> | null;
    acp: Map<string, number[]> | null;
    doorsWindows: Map<string, number[]> | null;
  } = {
    sheathing: null,
    walls: null,
    floors: null,
    acp: null,
    doorsWindows: null,
  };

  let reapplyHiddenLayers = async () => {};
  let applyInstallCompleteStage = async (_quick = false) => {};
  let restoreInstallBuildFilters = async () => {};

  type PanelSelectionEntry = {
    modelId: string;
    panelLocalId: number;
    fragmentIds: number[];
    name?: string;
    /** BIMSF_Container mark (FT-1001) — one logical panel may span models */
    bimsfKey?: string;
  };

  /** Active multi-panel selection (panels chosen via selection tool or tree) */
  let selectedPanels: PanelSelectionEntry[] = [];

  /** Snapshot of fragment highlights for 2D view re-sync */
  let lastFragmentHighlight: {
    modelId: string;
    ids: number[];
    /** BIMSF: structure=steel, mep=Revit colours, neighbor=yellow, connector=amber */
    style?: 'structure' | 'mep' | 'default' | 'neighbor' | 'connector';
  }[] = [];
  /** Prevents stainless / Revit colour restore from overwriting an active selection. */
  let fragmentSelectionActive = false;

  const getModelMapId = (m: FRAGS.FragmentsModel): string | null => {
    for (const [id, ref] of models.entries()) {
      if (ref === m) return id;
    }
    return null;
  };

  const saveFragmentHighlightSnapshot = (
    entries: {
      modelId: string;
      ids: number[];
      style?: 'structure' | 'mep' | 'default' | 'neighbor' | 'connector';
    }[]
  ) => {
    lastFragmentHighlight = entries
      .filter((e) => e.modelId && e.ids.length)
      .map((e) => ({
        modelId: e.modelId,
        ids: [...e.ids],
        style: e.style || 'default',
      }));
  };

  /** Structure framing highlight on BIMSF select (stainless steel) */
  const STEEL_SELECT_COLOR = BIMSF_STAINLESS_COLOR;
  /** Fallback when an MEP element has no Revit colour map entry */
  const MEP_SELECT_FALLBACK = '#EA580C';
  const DEFAULT_SELECT_COLOR = '#0047AB';
  /** Adjacent Structure panels for installation (light yellow — easy on white bg) */
  const BIMSF_NEIGHBOR_COLOR = '#FDE68A';
  /** Connectors / anchor bolts linked to a panel (warm amber) */
  const BIMSF_CONNECTOR_COLOR = '#E8A04A';

  /** BIMSF marks that are fasteners/connectors — not install panels. */
  const isBimsfConnectorKey = (key: string): boolean => {
    const name = (bimsfDisplayByKey.get(key) || key || '')
      .toLowerCase()
      .replace(/^\*/, '')
      .trim();
    if (!name) return false;
    // Panel marks like CD-1001 / LB1001 stay as panels
    if (/^[a-z]{1,4}[-_]?\d{2,8}$/i.test(name)) return false;
    if (isFoundationMark(name)) return false;
    if (/\banchor\s*bolts?\b/i.test(name)) return true;
    if (/^connectors?$/i.test(name)) return true;
    if (/\bconnectors?\b/i.test(name)) return true;
    return false;
  };

  const bimsfLocalKey = (modelId: string, localId: number) => `${modelId}:${localId}`;

  const findBimsfPanelKey = (modelId: string, localId: number): string | null => {
    const direct = bimsfLocalToKey.get(bimsfLocalKey(modelId, localId));
    if (direct && !isBimsfConnectorKey(direct)) return direct;
    // Clicked a fastener: still try host panel via other models / later IFC walk
    if (direct && isBimsfConnectorKey(direct)) return null;
    for (const [key, byModel] of bimsfIndex.entries()) {
      if (isBimsfConnectorKey(key)) continue;
      const ids = byModel.get(modelId);
      if (ids && ids.includes(localId)) return key;
    }
    return null;
  };

  const canonicalLocalIdForBimsf = (modelId: string, panelKey: string, fallback: number): number => {
    const ids = bimsfIndex.get(panelKey)?.get(modelId);
    if (!ids?.length) return fallback;
    return ids.reduce((min, id) => (id < min ? id : min), ids[0]);
  };

  const applyGhostAndHighlights = async (
    highlights: {
      modelId: string;
      ids: number[];
      style?: 'structure' | 'mep' | 'default' | 'neighbor' | 'connector';
    }[]
  ) => {
    fragmentSelectionActive = highlights.some((h) => h.ids?.length);
    const tasks: Promise<any>[] = [];
    for (const [, m] of models.entries()) tasks.push(m.resetHighlight(undefined));
    await Promise.all(tasks);
    tasks.length = 0;
    for (const [, m] of models.entries()) {
      tasks.push(
        m.highlight(undefined, {
          color: new THREE.Color(0xcccccc),
          opacity: 0.2,
          transparent: true,
          renderedFaces: FRAGS.RenderedFaces.TWO,
        })
      );
    }
    await Promise.all(tasks);

    const highlightWithOwnColors = async (
      targetModel: FRAGS.FragmentsModel,
      modelId: string,
      ids: number[],
      fallbackHex: string
    ) => {
      const revitColors = revitColorByModel.get(modelId);
      const byColor = new Map<string, number[]>();
      const unmapped: number[] = [];
      for (const localId of ids) {
        const hex = revitColors?.get(localId);
        if (hex) {
          const list = byColor.get(hex) || [];
          list.push(localId);
          byColor.set(hex, list);
        } else {
          unmapped.push(localId);
        }
      }
      for (const [hex, colorIds] of byColor) {
        await targetModel.highlight(colorIds, {
          color: new THREE.Color(hex),
          opacity: 1,
          transparent: false,
          renderedFaces: FRAGS.RenderedFaces.TWO,
        });
      }
      if (unmapped.length) {
        await targetModel.highlight(unmapped, {
          color: new THREE.Color(fallbackHex),
          opacity: 1,
          transparent: false,
          renderedFaces: FRAGS.RenderedFaces.TWO,
        });
      }
    };

    for (const entry of highlights) {
      const targetModel = models.get(entry.modelId);
      if (!targetModel || !entry.ids.length) continue;

      const disc = modelDisciplineById.get(entry.modelId);
      const style =
        entry.style ||
        (disc === 'mep' ? 'mep' : disc === 'structure' ? 'structure' : 'default');

      if (style === 'neighbor') {
        await targetModel.highlight(entry.ids, {
          color: new THREE.Color(BIMSF_NEIGHBOR_COLOR),
          opacity: 1,
          transparent: false,
          renderedFaces: FRAGS.RenderedFaces.TWO,
        });
      } else if (style === 'connector') {
        await targetModel.highlight(entry.ids, {
          color: new THREE.Color(BIMSF_CONNECTOR_COLOR),
          opacity: 1,
          transparent: false,
          renderedFaces: FRAGS.RenderedFaces.TWO,
        });
      } else if (style === 'structure') {
        await targetModel.highlight(entry.ids, {
          color: new THREE.Color(STEEL_SELECT_COLOR),
          opacity: 1,
          transparent: false,
          renderedFaces: FRAGS.RenderedFaces.TWO,
          customId: BIMSF_STAINLESS_ID,
        } as any);
      } else if (style === 'mep') {
        await highlightWithOwnColors(
          targetModel,
          entry.modelId,
          entry.ids,
          MEP_SELECT_FALLBACK
        );
      } else {
        await targetModel.highlight(entry.ids, {
          color: new THREE.Color(DEFAULT_SELECT_COLOR),
          opacity: 1,
          transparent: false,
          renderedFaces: FRAGS.RenderedFaces.TWO,
        });
      }
    }
    await fragments.update(true);
    console.log(
      '🎯 BIMSF highlight',
      highlights.map((h) => `${h.style || 'sel'}:${h.ids.length}`).join(' ')
    );
  };

  const reapplyLastFragmentGhostSelection = async () => {
    if (!lastFragmentHighlight.length) return;
    try {
      await applyGhostAndHighlights(lastFragmentHighlight);
    } catch (e) {
      console.warn('reapplyLastFragmentGhostSelection:', e);
    }
  };

  // Initialize 2D Views Manager
  let views2d: Views2DManager | null = null;
  try {
    views2d = new Views2DManager({
      components,
      world,
      fragments,
      obcFragments,
      models,
      onAfterEnsureModelsVisible: async () => {
        await reapplyLastFragmentGhostSelection();
      },
    });
    console.log('✅ 2D Views Manager initialized');
  } catch (e) {
    console.warn('⚠️ Could not initialize 2D Views Manager:', e);
  }

  // Fetch .frag bytes via API (not MinIO presign) so tunnel / LAN work when MinIO is localhost-only
  const fetchModelArrayBuffer = async (modelId: string): Promise<ArrayBuffer> => {
    const token = localStorage.getItem('auth_token');
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(`${API_BASE_URL}/models/${modelId}/download`, {
      headers,
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`Failed to download model: ${res.status} ${res.statusText}`);
    }
    return res.arrayBuffer();
  };

  /**
   * Build GlobalId / Tag → localId maps from Fragments item data, then apply
   * Revit publish colour map so MEP system colours match Revit (DCW blue, etc.).
   */
  const applyRevitColorMap = async (modelId: string, model: FRAGS.FragmentsModel) => {
    const token = localStorage.getItem('auth_token');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(`${API_BASE_URL}/models/${modelId}/color-map`, {
      headers,
      cache: 'no-store',
    });
    if (!res.ok) {
      console.warn(`color-map HTTP ${res.status} for model ${modelId}`);
      return;
    }
    const payload = await res.json();
    const byGlobalId: Record<string, string> = payload.byGlobalId || {};
    const byElementId: Record<string, string> = payload.byElementId || {};
    if (!Object.keys(byGlobalId).length && !Object.keys(byElementId).length) {
      console.log(`🎨 No Revit color map for model ${modelId}`);
      return;
    }

    let geomIds: number[] = [];
    try {
      if (typeof (model as any).getItemsIdsWithGeometry === 'function') {
        geomIds = await (model as any).getItemsIdsWithGeometry();
      } else {
        const items = await model.getItemsWithGeometry();
        geomIds = (items || []).map((g: any) => (typeof g === 'number' ? g : g?.localId)).filter((id: any) => Number.isFinite(Number(id))).map(Number);
      }
    } catch (e) {
      console.warn('getItemsWithGeometry failed while applying colors:', e);
      return;
    }

    const localColor = new Map<number, string>();
    const BATCH = 250;
    for (let i = 0; i < geomIds.length; i += BATCH) {
      const batch = geomIds.slice(i, i + BATCH);
      let rows: any[] = [];
      try {
        rows = await model.getItemsData(batch, {
          attributesDefault: false,
          attributes: ['GlobalId', 'Tag', 'Name'],
        });
      } catch {
        continue;
      }
      for (let j = 0; j < rows.length; j++) {
        const row = rows[j];
        if (!row) continue;
        const gid = row.GlobalId && 'value' in row.GlobalId ? String(row.GlobalId.value) : '';
        const tag = row.Tag && 'value' in row.Tag ? String(row.Tag.value) : '';
        const name = row.Name && 'value' in row.Name ? String(row.Name.value) : '';
        const idFromName = name.match(/:(\d+)\s*$/)?.[1] || '';
        const color =
          (gid && byGlobalId[gid]) ||
          (tag && byElementId[tag]) ||
          (idFromName && byElementId[idFromName]) ||
          null;
        if (color) localColor.set(batch[j], color);
      }
    }

    if (localColor.size === 0) {
      console.warn(`🎨 Color map present but 0 localIds matched for model ${modelId}`);
      return;
    }

    revitColorByModel.set(modelId, localColor);

    // Group localIds by colour for fewer highlight calls
    const byColor = new Map<string, number[]>();
    localColor.forEach((hex, localId) => {
      const list = byColor.get(hex) || [];
      list.push(localId);
      byColor.set(hex, list);
    });

    for (const [hex, ids] of byColor) {
      try {
        await model.highlight(ids, {
          color: new THREE.Color(hex),
          renderedFaces: 1,
          opacity: 1,
          transparent: false,
        });
      } catch (e) {
        console.warn(`Failed to apply color ${hex} to ${ids.length} items:`, e);
      }
    }

    console.log(`🎨 Applied Revit colors to ${localColor.size} elements in model ${modelId}`);
    fragments.update(true);
  };

  /** Normalize BIMSF id for matching (strip leading *). */
  const normalizeBimsfId = (raw: string): string =>
    String(raw || '')
      .replace(/^\*/, '')
      .trim();

  /**
   * panelKey (lowercased display id) → Map(modelId → localIds[])
   * Built from GET /models/:id/bimsf-map after each FRAG load.
   */
  const bimsfIndex = new Map<string, Map<string, number[]>>();
  const bimsfDisplayByKey = new Map<string, string>();
  /** panelKey → Revit element IDs from the publish sidecar */
  const bimsfSidecarElementIds = new Map<string, Set<string>>();
  /** panelKey → IFC GlobalIds from the publish sidecar */
  const bimsfSidecarGlobalIds = new Map<string, Set<string>>();
  /** `${modelId}:${localId}` → BIMSF panel key */
  const bimsfLocalToKey = new Map<string, string>();
  /** panelKey → checked disciplines (M/S/A) for cross-model highlight */
  const bimsfChecked = new Map<string, Set<DisciplineKey>>();
  /** Fallback when bimsfIndex is empty — from GET /projects/:id/bimsf-panels */
  const bimsfPanelDisciplineHints = new Map<string, Set<DisciplineKey>>();
  /** Aggregate architecture marks resolved via hide-layer scans when not in bimsfIndex */
  const ARCH_LAYER_PANEL_KEYS: Record<string, 'acp' | 'doorsWindows'> = {
    acp: 'acp',
    doors_windows: 'doorsWindows',
    doorswindows: 'doorsWindows',
  };
  /** Assigned after hide-layer helpers initialize (used by BIMSF selection fallback). */
  let resolveArchLayerPanelIds:
    | ((panelKey: string) => Promise<Map<string, number[]> | null>)
    | null = null;
  let findOverlappingArchIds:
    | ((panelKey: string) => Promise<Map<string, number[]>>)
    | null = null;
  /** Cached world AABB per BIMSF panel (for adjacency) */
  const bimsfBoundsCache = new Map<string, THREE.Box3>();
  /** Panel whose connected neighbors are shown in yellow (toggle) */
  let bimsfNeighborFocusKey: string | null = null;
  /** Panel keys with C (connectors) focus on */
  const bimsfConnectorFocusKeys = new Set<string>();

  /** Installation sequencing mode — progressive panel reveal (fast, no ghost) */
  let installSequenceActive = false;
  let installSequenceKeys: string[] = [];
  let installSequenceIndex = 0;
  let installPlaying = false;
  let installPlayToken = 0;
  let installPlayAdvancing = false;
  let installSavedHideLayers: typeof hideLayerState | null = null;
  /** BIMSF localIds in the sequence (modelId → ids) */
  const installAllIdsByModel = new Map<string, number[]>();
  /** Non-sequence geometry hidden while in install mode (restored on exit) */
  const installOtherIdsByModel = new Map<string, number[]>();
  /** Per-panel attached connectors (built once on enter) */
  const installConnectorCache = new Map<
    string,
    { byModel: Map<string, number[]>; byMark: Record<string, number>; count: number }
  >();
  let installProjectConnectorTotals: Array<{ mark: string; count: number }> = [];
  let installLevelConnectorTotals: Array<{
    floor: number;
    label: string;
    total: number;
    byMark: Record<string, number>;
  }> = [];
  /** All connector localIds (to hide/show during sequence) */
  const installAllConnectorIdsByModel = new Map<string, number[]>();

  const indexBimsfMapForModel = async (
    modelId: string,
    model: FRAGS.FragmentsModel,
    apiModelId?: string
  ) => {
    const mapSourceId = apiModelId || modelId;
    const token = localStorage.getItem('auth_token');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(`${API_BASE_URL}/models/${mapSourceId}/bimsf-map`, {
      headers,
      cache: 'no-store',
    });
    if (!res.ok) {
      console.warn(`bimsf-map HTTP ${res.status} for model ${mapSourceId}`);
      return;
    }
    const payload = await res.json();
    const byGlobalId: Record<string, string> = payload.byGlobalId || {};
    const byElementId: Record<string, string> = payload.byElementId || {};
    if (!Object.keys(byGlobalId).length && !Object.keys(byElementId).length) {
      console.log(`🧩 No BIMSF map for model ${modelId}`);
      return;
    }

    // Reverse index: panel mark (FT-1001) → canonical BIMSF string
    // Used when IFC Tag/Name carries the container name instead of Revit ElementId
    const byMark = new Map<string, string>();
    const addMark = (raw: string) => {
      const display = normalizeBimsfId(raw) || raw;
      if (!display) return;
      byMark.set(display.toLowerCase(), display);
      byMark.set(String(raw).toLowerCase(), display);
    };
    for (const raw of Object.values(byElementId)) addMark(String(raw));
    for (const raw of Object.values(byGlobalId)) addMark(String(raw));
    const panelsList = Array.isArray(payload.panels) ? payload.panels : [];
    for (const p of panelsList) {
      if (p?.displayName) addMark(String(p.displayName));
      if (p?.bimsf) addMark(String(p.bimsf));
      if (p?.id) addMark(String(p.id));
    }
    const byPanel = payload.bimsfMap?.byPanel;
    if (byPanel && typeof byPanel === 'object') {
      for (const [pid, info] of Object.entries(byPanel as Record<string, any>)) {
        addMark(pid);
        if ((info as any)?.displayName) addMark(String((info as any).displayName));
        if ((info as any)?.bimsf) addMark(String((info as any).bimsf));
      }
    }
    for (const [gid, raw] of Object.entries(byGlobalId)) {
      const display = normalizeBimsfId(String(raw)) || String(raw);
      const key = display.replace(/^\*/, '').trim().toLowerCase();
      if (!key || isBimsfConnectorKey(key)) continue;
      let gids = bimsfSidecarGlobalIds.get(key);
      if (!gids) {
        gids = new Set();
        bimsfSidecarGlobalIds.set(key, gids);
      }
      gids.add(String(gid));
    }

    let geomIds: number[] = [];
    try {
      if (typeof (model as any).getItemsIdsWithGeometry === 'function') {
        geomIds = await (model as any).getItemsIdsWithGeometry();
      } else {
        const items = await model.getItemsWithGeometry();
        geomIds = (items || [])
          .map((g: any) => (typeof g === 'number' ? g : g?.localId))
          .filter((id: any) => Number.isFinite(Number(id)))
          .map(Number);
      }
    } catch (e) {
      console.warn('getItemsWithGeometry failed while indexing BIMSF:', e);
      return;
    }

    let matched = 0;
    const BATCH = 250;
    for (let i = 0; i < geomIds.length; i += BATCH) {
      const batch = geomIds.slice(i, i + BATCH);
      let rows: any[] = [];
      try {
        rows = await model.getItemsData(batch, {
          attributesDefault: false,
          attributes: ['GlobalId', 'Tag', 'Name', 'ObjectType'],
        });
      } catch {
        continue;
      }
      for (let j = 0; j < rows.length; j++) {
        const row = rows[j];
        if (!row) continue;
        const gid = row.GlobalId && 'value' in row.GlobalId ? String(row.GlobalId.value) : '';
        const tag = row.Tag && 'value' in row.Tag ? String(row.Tag.value) : '';
        const name = row.Name && 'value' in row.Name ? String(row.Name.value) : '';
        const objectType =
          row.ObjectType && 'value' in row.ObjectType ? String(row.ObjectType.value) : '';
        const idFromName = name.match(/:(\d+)\s*$/)?.[1] || '';

        // Prefer ElementId / GlobalId remap; also match Tag/Name when they hold FT-1001 etc.
        let raw: string | null =
          (gid && byGlobalId[gid]) ||
          (tag && byElementId[tag]) ||
          (idFromName && byElementId[idFromName]) ||
          null;

        if (!raw && tag) {
          const hit = byMark.get(tag.replace(/^\*/, '').trim().toLowerCase());
          if (hit) raw = hit;
        }
        if (!raw && name) {
          // Name may be "Family:Type:FT-1001" or contain the mark
          const cleaned = name.replace(/^\*/, '').trim();
          const direct = byMark.get(cleaned.toLowerCase());
          if (direct) raw = direct;
          else {
            for (const [mark, display] of byMark) {
              if (mark.length < 3) continue;
              if (cleaned.toLowerCase().includes(mark)) {
                raw = display;
                break;
              }
            }
          }
        }
        if (!raw && objectType) {
          const hit = byMark.get(objectType.replace(/^\*/, '').trim().toLowerCase());
          if (hit) raw = hit;
        }
        if (!raw) {
          const fromName = canonicalBimsfMark(name) || canonicalBimsfMark(tag) || canonicalBimsfMark(objectType);
          if (fromName) raw = fromName;
        }

        if (!raw) continue;
        const display = normalizeBimsfId(raw) || raw;
        const key = display.toLowerCase();
        bimsfDisplayByKey.set(key, display);
        let byModel = bimsfIndex.get(key);
        if (!byModel) {
          byModel = new Map();
          bimsfIndex.set(key, byModel);
        }
        const list = byModel.get(modelId) || [];
        list.push(batch[j]);
        byModel.set(modelId, list);
        bimsfLocalToKey.set(`${modelId}:${batch[j]}`, key);
        matched += 1;
      }
    }

    // Second pass: GlobalId remap when Tag/Name missed (common on ACP cladding walls)
    const unmapped = geomIds.filter((id) => !bimsfLocalToKey.has(bimsfLocalKey(modelId, id)));
    for (let i = 0; i < unmapped.length; i += BATCH) {
      const batch = unmapped.slice(i, i + BATCH);
      let rows: any[] = [];
      try {
        rows = await model.getItemsData(batch, {
          attributesDefault: false,
          attributes: ['GlobalId'],
        });
      } catch {
        continue;
      }
      for (let j = 0; j < rows.length; j++) {
        const row = rows[j];
        if (!row) continue;
        const gid =
          row.GlobalId && 'value' in row.GlobalId ? String(row.GlobalId.value) : '';
        const raw = gid && byGlobalId[gid] ? byGlobalId[gid] : null;
        if (!raw) continue;
        const display = normalizeBimsfId(raw) || raw;
        const key = display.toLowerCase();
        if (isBimsfConnectorKey(key)) continue;
        bimsfDisplayByKey.set(key, display);
        let byModel = bimsfIndex.get(key);
        if (!byModel) {
          byModel = new Map();
          bimsfIndex.set(key, byModel);
        }
        const list = byModel.get(modelId) || [];
        list.push(batch[j]);
        byModel.set(modelId, list);
        bimsfLocalToKey.set(bimsfLocalKey(modelId, batch[j]), key);
        matched += 1;
      }
    }

    // Third pass: publish-sidecar byPanel Revit ElementId lists (ACP walls often miss Tag/Name)
    const sidecarByPanel = payload.bimsfMap?.byPanel;
    if (sidecarByPanel && typeof sidecarByPanel === 'object') {
      const elementToPanelKey = new Map<string, string>();
      for (const [panelId, info] of Object.entries(sidecarByPanel as Record<string, any>)) {
        const display = normalizeBimsfId((info as any)?.displayName || panelId) || String(panelId);
        const key = display.toLowerCase();
        if (isBimsfConnectorKey(key)) continue;
        bimsfDisplayByKey.set(key, display);
        let sidecar = bimsfSidecarElementIds.get(key);
        if (!sidecar) {
          sidecar = new Set();
          bimsfSidecarElementIds.set(key, sidecar);
        }
        for (const eid of (info as any)?.elementIds || []) {
          const id = String(eid).trim();
          if (!id) continue;
          elementToPanelKey.set(id, key);
          sidecar.add(id);
        }
      }
      const stillUnmapped = geomIds.filter((id) => !bimsfLocalToKey.has(bimsfLocalKey(modelId, id)));
      for (let i = 0; i < stillUnmapped.length; i += BATCH) {
        const batch = stillUnmapped.slice(i, i + BATCH);
        let rows: any[] = [];
        try {
          rows = await model.getItemsData(batch, {
            attributesDefault: false,
            attributes: ['Tag', 'Name'],
          });
        } catch {
          continue;
        }
        for (let j = 0; j < rows.length; j++) {
          const row = rows[j];
          if (!row) continue;
          const tag = row.Tag && 'value' in row.Tag ? String(row.Tag.value) : '';
          const name = row.Name && 'value' in row.Name ? String(row.Name.value) : '';
          const idFromName = name.match(/:(\d+)\s*$/)?.[1] || '';
          const revitId = (tag && /^\d+$/.test(tag) ? tag : null) || idFromName;
          if (!revitId) continue;
          const panelKey = elementToPanelKey.get(revitId);
          if (!panelKey) continue;
          let byModel = bimsfIndex.get(panelKey);
          if (!byModel) {
            byModel = new Map();
            bimsfIndex.set(panelKey, byModel);
          }
          const list = byModel.get(modelId) || [];
          list.push(batch[j]);
          byModel.set(modelId, list);
          bimsfLocalToKey.set(bimsfLocalKey(modelId, batch[j]), panelKey);
          matched += 1;
        }
      }
    }

    console.log(`🧩 Indexed BIMSF for ${matched} localIds in model ${modelId}`);
  };

  const loadBimsfPanelDisciplineHints = async () => {
    bimsfPanelDisciplineHints.clear();
    if (!projectIdFromUrl) return;
    try {
      const token = localStorage.getItem('auth_token');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(`${API_BASE_URL}/projects/${projectIdFromUrl}/bimsf-panels`, {
        headers,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      for (const p of data.panels || []) {
        const key = String(p.displayName || p.id || '')
          .replace(/^\*/, '')
          .trim()
          .toLowerCase();
        if (!key) continue;
        const discs = new Set<DisciplineKey>();
        for (const [cat, count] of Object.entries(p.byCategory || {})) {
          if (!count) continue;
          const c = String(cat).toUpperCase();
          if (c === 'STRUCTURE' || c === 'STRUCTURAL') discs.add('structure');
          else if (c === 'ARCHITECTURE' || c === 'ARCHITECTURAL' || c === 'ARCH') {
            discs.add('architecture');
          } else if (c === 'MEP' || c === 'ELECTRICAL') discs.add('mep');
        }
        if (discs.size) bimsfPanelDisciplineHints.set(key, discs);
      }
    } catch (e) {
      console.warn('loadBimsfPanelDisciplineHints:', e);
    }
  };

  const mergeHighlightEntries = (
    entries: {
      modelId: string;
      ids: number[];
      style?: 'structure' | 'mep' | 'default' | 'neighbor' | 'connector';
    }[]
  ): {
    modelId: string;
    ids: number[];
    style?: 'structure' | 'mep' | 'default' | 'neighbor' | 'connector';
  }[] => {
    const map = new Map<
      string,
      {
        modelId: string;
        ids: Set<number>;
        style?: 'structure' | 'mep' | 'default' | 'neighbor' | 'connector';
      }
    >();
    for (const e of entries) {
      if (!e.modelId || !e.ids?.length) continue;
      // Keep neighbor yellow separate from selection styles on the same model
      const mapKey = `${e.modelId}::${e.style || 'default'}`;
      let row = map.get(mapKey);
      if (!row) {
        row = { modelId: e.modelId, ids: new Set(), style: e.style };
        map.set(mapKey, row);
      }
      for (const id of e.ids) row.ids.add(id);
      if (e.style) row.style = e.style;
    }
    return [...map.values()].map((row) => ({
      modelId: row.modelId,
      ids: [...row.ids],
      style: row.style,
    }));
  };

  const getDisciplinesForPanel = (panelKey: string): Set<DisciplineKey> => {
    const found = new Set<DisciplineKey>();
    const byModel = bimsfIndex.get(panelKey);
    if (byModel) {
      for (const modelId of byModel.keys()) {
        const disc = modelDisciplineById.get(modelId);
        if (disc) found.add(disc);
      }
    }
    const hint = bimsfPanelDisciplineHints.get(panelKey);
    if (hint) hint.forEach((d) => found.add(d));
    if (!found.size && ARCH_LAYER_PANEL_KEYS[panelKey]) {
      found.add('architecture');
    }
    return found;
  };

  const styleForDiscipline = (disc: DisciplineKey): 'structure' | 'mep' | 'default' => {
    if (disc === 'mep') return 'mep';
    if (disc === 'structure') return 'structure';
    return 'default';
  };

  const attrText = (row: any, name: string): string => {
    const cell = row?.[name];
    if (!cell) return '';
    return 'value' in cell ? String(cell.value || '') : String(cell || '');
  };

  const findLocalIdsByPanelMark = async (
    model: FRAGS.FragmentsModel,
    panelKey: string
  ): Promise<number[]> => {
    const display = bimsfDisplayByKey.get(panelKey) || panelKey;
    const key = display.replace(/^\*/, '').trim().toLowerCase();
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const token = new RegExp(`(?:^|[^A-Za-z0-9])${escaped}(?:[^A-Za-z0-9]|$)`, 'i');
    const sidecar = bimsfSidecarElementIds.get(panelKey) || new Set<string>();
    const sidecarGuids = bimsfSidecarGlobalIds.get(panelKey) || new Set<string>();
    const found = new Set<number>();

    try {
      const queried = await model.getItemsByQuery({
        attributes: {
          aggregation: 'inclusive',
          queries: [
            { name: /^Tag$/i, value: token },
            { name: /^Name$/i, value: token },
            { name: /^ObjectType$/i, value: token },
            { name: /^BIMSF_Container$/i, value: token },
            { name: /^Mark$/i, value: token },
          ],
        },
      });
      for (const id of queried || []) {
        const n = Number(id);
        if (Number.isFinite(n)) found.add(n);
      }
    } catch {
      /* query engine may not know every attribute */
    }

    if (found.size) return [...found];

    let geomIds: number[] = [];
    try {
      if (typeof (model as any).getItemsIdsWithGeometry === 'function') {
        geomIds = await (model as any).getItemsIdsWithGeometry();
      } else {
        const items = await model.getItemsWithGeometry();
        geomIds = (items || [])
          .map((g: any) => (typeof g === 'number' ? g : g?.localId))
          .filter((id: any) => Number.isFinite(Number(id)))
          .map(Number);
      }
    } catch {
      return [];
    }

    const BATCH = 250;
    for (let i = 0; i < geomIds.length; i += BATCH) {
      const batch = geomIds.slice(i, i + BATCH);
      let rows: any[] = [];
      try {
        rows = await model.getItemsData(batch, {
          attributesDefault: false,
          attributes: ['Tag', 'Name', 'ObjectType', 'BIMSF_Container', 'Mark', 'GlobalId'],
        });
      } catch {
        continue;
      }
      for (let j = 0; j < rows.length; j++) {
        const row = rows[j];
        if (!row) continue;
        const tag = attrText(row, 'Tag');
        const name = attrText(row, 'Name');
        const objectType = attrText(row, 'ObjectType');
        const container = attrText(row, 'BIMSF_Container');
        const mark = attrText(row, 'Mark');
        const gid = attrText(row, 'GlobalId');
        const blob = `${tag} ${name} ${objectType} ${container} ${mark}`;
        const idsInName = [...name.matchAll(/:(\d+)/g)].map((m) => m[1]);
        const revitId = (/^\d+$/.test(tag) ? tag : '') || idsInName[idsInName.length - 1] || '';
        const sidecarHit =
          (revitId && sidecar.has(revitId)) ||
          idsInName.some((id) => sidecar.has(id)) ||
          [...sidecar].some((id) => tag === id || name.includes(`:${id}`));
        if (token.test(blob) || sidecarHit || (gid && sidecarGuids.has(gid))) {
          found.add(batch[j]);
        }
      }
    }
    return [...found];
  };

  /** Highlight checked M/S/A panels, yellow neighbors, and amber connectors (C). */
  const applyBimsfCheckedSelection = async (focus = true) => {
    const highlights: {
      modelId: string;
      ids: number[];
      style: 'structure' | 'mep' | 'default' | 'neighbor' | 'connector';
    }[] = [];
    const allLocalIds: number[] = [];

    for (const [panelKey, checked] of bimsfChecked.entries()) {
      if (!checked.size) continue;
      let byModel = bimsfIndex.get(panelKey);
      if (!byModel && resolveArchLayerPanelIds) {
        byModel = (await resolveArchLayerPanelIds(panelKey)) || undefined;
      }
      const covered = new Set<string>();
      if (byModel) {
        for (const [modelId, ids] of byModel) {
          if (!ids.length) continue;
          const disc = modelDisciplineById.get(modelId);
          if (disc && !checked.has(disc)) continue;
          highlights.push({
            modelId,
            ids,
            style: disc ? styleForDiscipline(disc) : 'default',
          });
          allLocalIds.push(...ids);
          covered.add(modelId);
        }
      }
      for (const [modelId, model] of models.entries()) {
        const disc = modelDisciplineById.get(modelId);
        if (disc && !checked.has(disc)) continue;
        if (covered.has(modelId) && disc !== 'architecture') continue;
        const ids = await findLocalIdsByPanelMark(model, panelKey);
        if (!ids.length) continue;
        highlights.push({
          modelId,
          ids,
          style: disc ? styleForDiscipline(disc) : 'default',
        });
        allLocalIds.push(...ids);
      }
      if (checked.has('architecture') && findOverlappingArchIds) {
        try {
          const overlapping = await findOverlappingArchIds(panelKey);
          for (const [modelId, ids] of overlapping) {
            if (!ids.length) continue;
            highlights.push({ modelId, ids, style: 'default' });
            allLocalIds.push(...ids);
          }
        } catch (e) {
          console.warn('findOverlappingArchIds:', e);
        }
      }
    }

    // Neighbors: Structure = light yellow; MEP keeps system colours (skip connector marks)
    if (bimsfNeighborFocusKey) {
      const neighborKeys = await findAdjacentBimsfPanels(bimsfNeighborFocusKey);
      for (const nKey of neighborKeys) {
        if (isBimsfConnectorKey(nKey)) continue;
        const byModel = bimsfIndex.get(nKey);
        if (!byModel) continue;
        for (const [modelId, ids] of byModel) {
          const disc = modelDisciplineById.get(modelId);
          if (disc === 'mep') {
            highlights.push({ modelId, ids, style: 'mep' });
          } else {
            highlights.push({ modelId, ids, style: 'neighbor' });
          }
          allLocalIds.push(...ids);
        }
      }
    }

    // C toggle: only connector/bolt elements attached to this panel's structure
    for (const panelKey of bimsfConnectorFocusKeys) {
      const linked = await findConnectedConnectorLocalIds(panelKey);
      for (const [modelId, ids] of linked.byModel) {
        if (!ids.length) continue;
        highlights.push({ modelId, ids, style: 'connector' });
        allLocalIds.push(...ids);
      }
    }

    const merged = mergeHighlightEntries(highlights);
    saveFragmentHighlightSnapshot(merged);
    selectedPanels = [];
    try {
      updateSelectionStatusBar();
    } catch {
      /* status bar may not be ready */
    }

    if (!merged.length) {
      fragmentSelectionActive = false;
      const tasks: Promise<any>[] = [];
      for (const [, m] of models.entries()) tasks.push(m.resetHighlight(undefined));
      await Promise.all(tasks);
      try {
        await reapplyRevitColors();
      } catch {
        /* optional */
      }
      await fragments.update(true);
      return;
    }

    await applyGhostAndHighlights(merged);
    if (focus && allLocalIds.length) {
      const focusIds = merged
        .filter((h) => h.style !== 'default')
        .flatMap((h) => h.ids);
      await focusCameraOnLocalIds(focusIds.length ? focusIds : allLocalIds, { closer: 0.9 });
    }
  };

  const ensureBimsfPanelBounds = async (panelKey: string): Promise<THREE.Box3 | null> => {
    const cached = bimsfBoundsCache.get(panelKey);
    if (cached) return cached;
    const byModel = bimsfIndex.get(panelKey);
    if (!byModel) return null;
    const union = new THREE.Box3();
    let any = false;
    for (const [modelId, ids] of byModel) {
      const model = models.get(modelId);
      if (!model || !ids.length) continue;
      // Prefer structure bounds for adjacency (framing defines the panel box)
      const disc = modelDisciplineById.get(modelId);
      if (disc === 'mep' && byModel.size > 1) continue;
      try {
        const boxes = await model.getBoxes(ids);
        for (const b of boxes || []) {
          if (b && !b.isEmpty()) {
            union.union(b);
            any = true;
          }
        }
      } catch {
        /* ignore */
      }
    }
    // If structure skipped everything, fall back to all models
    if (!any) {
      for (const [modelId, ids] of byModel) {
        const model = models.get(modelId);
        if (!model || !ids.length) continue;
        try {
          const boxes = await model.getBoxes(ids);
          for (const b of boxes || []) {
            if (b && !b.isEmpty()) {
              union.union(b);
              any = true;
            }
          }
        } catch {
          /* ignore */
        }
      }
    }
    if (!any) return null;
    bimsfBoundsCache.set(panelKey, union);
    return union;
  };

  /** True when AABBs touch or nearly touch on a face (left/right/top/bottom/end). */
  const boxesAdjacent = (a: THREE.Box3, b: THREE.Box3, gap = 0.12): boolean => {
    const ax0 = a.min.x;
    const ax1 = a.max.x;
    const ay0 = a.min.y;
    const ay1 = a.max.y;
    const az0 = a.min.z;
    const az1 = a.max.z;
    const bx0 = b.min.x;
    const bx1 = b.max.x;
    const by0 = b.min.y;
    const by1 = b.max.y;
    const bz0 = b.min.z;
    const bz1 = b.max.z;

    // Separated beyond gap on any axis → not neighbors
    if (ax1 + gap < bx0 || bx1 + gap < ax0) return false;
    if (ay1 + gap < by0 || by1 + gap < ay0) return false;
    if (az1 + gap < bz0 || bz1 + gap < az0) return false;

    const touchX = Math.abs(ax1 - bx0) <= gap || Math.abs(bx1 - ax0) <= gap;
    const touchY = Math.abs(ay1 - by0) <= gap || Math.abs(by1 - ay0) <= gap;
    const touchZ = Math.abs(az1 - bz0) <= gap || Math.abs(bz1 - az0) <= gap;

    // Must share/near-touch at least one face (not just coarse overlap)
    if (!(touchX || touchY || touchZ)) return false;

    // Overlap on the other axes (with gap tolerance)
    const overlapX = ax1 >= bx0 - gap && bx1 >= ax0 - gap;
    const overlapY = ay1 >= by0 - gap && by1 >= ay0 - gap;
    const overlapZ = az1 >= bz0 - gap && bz1 >= az0 - gap;
    return overlapX && overlapY && overlapZ;
  };

  const findAdjacentBimsfPanels = async (panelKey: string): Promise<string[]> => {
    const self = await ensureBimsfPanelBounds(panelKey);
    if (!self) return [];
    const neighbors: string[] = [];
    for (const key of bimsfIndex.keys()) {
      if (key === panelKey) continue;
      if (isBimsfConnectorKey(key)) continue; // connectors use C toggle, not branch
      const box = await ensureBimsfPanelBounds(key);
      if (box && boxesAdjacent(self, box)) neighbors.push(key);
    }
    return neighbors;
  };

  /** Loose spatial link: face-adjacent OR overlapping/embedded (bolts inside panel). */
  const boxesLinkedForConnector = (a: THREE.Box3, b: THREE.Box3, gap = 0.08): boolean => {
    if (boxesAdjacent(a, b, gap)) return true;
    const ae = a.clone().expandByScalar(gap);
    return ae.intersectsBox(b) || a.containsBox(b) || b.clone().expandByScalar(gap).intersectsBox(a);
  };

  /** Structure-only AABB for a panel (connectors attach to framing, not MEP). */
  const ensureBimsfStructureBounds = async (panelKey: string): Promise<THREE.Box3 | null> => {
    const byModel = bimsfIndex.get(panelKey);
    if (!byModel) return null;
    const union = new THREE.Box3();
    let any = false;
    for (const [modelId, ids] of byModel) {
      if (modelDisciplineById.get(modelId) !== 'structure') continue;
      const model = models.get(modelId);
      if (!model || !ids.length) continue;
      try {
        const boxes = await model.getBoxes(ids);
        for (const b of boxes || []) {
          if (b && !b.isEmpty()) {
            union.union(b);
            any = true;
          }
        }
      } catch {
        /* ignore */
      }
    }
    if (any) return union;
    // Fallback: full panel bounds if no structure geometry
    return ensureBimsfPanelBounds(panelKey);
  };

  /**
   * Individual connector / anchor-bolt elements attached to a panel's structure.
   * (BIMSF marks like "Connector" group ALL fasteners — we must filter by localId.)
   */
  const findConnectedConnectorLocalIds = async (
    panelKey: string
  ): Promise<{
    byModel: Map<string, number[]>;
    count: number;
    marks: string[];
    byMark: Record<string, number>;
  }> => {
    const self = await ensureBimsfStructureBounds(panelKey);
    if (!self || self.isEmpty()) {
      return { byModel: new Map(), count: 0, marks: [], byMark: {} };
    }

    const byModel = new Map<string, number[]>();
    const byMark: Record<string, number> = {};
    let count = 0;

    for (const [cKey, cByModel] of bimsfIndex.entries()) {
      if (!isBimsfConnectorKey(cKey)) continue;
      const markLabel = bimsfDisplayByKey.get(cKey) || cKey;
      for (const [modelId, ids] of cByModel) {
        if (modelDisciplineById.get(modelId) !== 'structure') continue;
        const model = models.get(modelId);
        if (!model || !ids.length) continue;

        const attached: number[] = [];
        try {
          const CHUNK = 80;
          for (let i = 0; i < ids.length; i += CHUNK) {
            const slice = ids.slice(i, i + CHUNK);
            const boxes = await model.getBoxes(slice);
            const boxList = boxes || [];
            for (let j = 0; j < slice.length; j++) {
              const box = boxList[j];
              if (!box || box.isEmpty()) continue;
              if (boxesLinkedForConnector(self, box, 0.1)) {
                attached.push(slice[j]);
              }
            }
          }
        } catch (e) {
          console.warn('connector attach test failed:', e);
          continue;
        }

        if (!attached.length) continue;
        byMark[markLabel] = (byMark[markLabel] || 0) + attached.length;
        const list = byModel.get(modelId) || [];
        list.push(...attached);
        byModel.set(modelId, list);
        count += attached.length;
      }
    }

    for (const [modelId, ids] of byModel) {
      byModel.set(modelId, [...new Set(ids)]);
    }

    return {
      byModel,
      count,
      marks: Object.keys(byMark),
      byMark,
    };
  };

  /** Project-wide connector element counts by BIMSF mark (Connector, Anchor Bolt, …). */
  const getProjectConnectorTotals = (): Array<{ mark: string; count: number }> => {
    const totals = new Map<string, number>();
    for (const [cKey, cByModel] of bimsfIndex.entries()) {
      if (!isBimsfConnectorKey(cKey)) continue;
      const mark = bimsfDisplayByKey.get(cKey) || cKey;
      let n = 0;
      for (const [modelId, ids] of cByModel) {
        if (modelDisciplineById.get(modelId) !== 'structure') continue;
        n += ids.length;
      }
      if (n > 0) totals.set(mark, (totals.get(mark) || 0) + n);
    }
    return [...totals.entries()]
      .map(([mark, count]) => ({ mark, count }))
      .sort((a, b) => a.mark.localeCompare(b.mark, undefined, { sensitivity: 'base' }));
  };

  const toggleBimsfConnectors = async (panelKey: string, enabled: boolean, focus = true) => {
    const key = String(panelKey || '')
      .replace(/^\*/, '')
      .trim()
      .toLowerCase();
    if (!key) return { ok: false, connectors: [] as string[], count: 0 };
    if (enabled) bimsfConnectorFocusKeys.add(key);
    else bimsfConnectorFocusKeys.delete(key);

    // Ensure the panel itself is selected (structure preferred) so installers see panel + connectors
    if (enabled && (!bimsfChecked.has(key) || !bimsfChecked.get(key)!.size)) {
      const available = getDisciplinesForPanel(key);
      // Prefer Structure when C is used — connectors attach to framing
      if (available.has('structure')) {
        bimsfChecked.set(key, new Set<DisciplineKey>(['structure']));
      } else {
        bimsfChecked.set(key, new Set(available));
      }
      syncBimsfCheckboxUi();
    }

    const linked = enabled
      ? await findConnectedConnectorLocalIds(key)
      : { byModel: new Map(), count: 0, marks: [] as string[] };
    await applyBimsfCheckedSelection(focus);
    console.log(
      `🔗 Connectors attached to ${key}: ${linked.count} element(s) from`,
      linked.marks
    );
    return {
      ok: true,
      connectors: linked.marks,
      count: linked.count,
    };
  };

  /**
   * Toggle yellow highlight of panels connected beside this one (L/R/Top/…).
   * Installation team view: focal panel stays M/S/A colours; neighbors = yellow.
   */
  const highlightBimsfNeighbors = async (panelKey: string) => {
    const key = String(panelKey || '')
      .replace(/^\*/, '')
      .trim()
      .toLowerCase();
    if (!key || !bimsfIndex.has(key)) {
      return { focus: null as string | null, neighbors: [] as string[] };
    }

    if (bimsfNeighborFocusKey === key) {
      bimsfNeighborFocusKey = null;
      await applyBimsfCheckedSelection(false);
      return { focus: null, neighbors: [] };
    }

    bimsfNeighborFocusKey = key;
    // Ensure the focal panel itself is selected so installers see the hub + yellow neighbors
    if (!bimsfChecked.has(key) || !bimsfChecked.get(key)!.size) {
      const available = getDisciplinesForPanel(key);
      bimsfChecked.clear();
      bimsfChecked.set(key, new Set(available));
      syncBimsfCheckboxUi();
    }

    const neighbors = await findAdjacentBimsfPanels(key);
    await applyBimsfCheckedSelection(true);
    console.log(
      `🌿 BIMSF neighbors of ${key}:`,
      neighbors.map((k) => bimsfDisplayByKey.get(k) || k)
    );
    return {
      focus: key,
      neighbors: neighbors.map((k) => bimsfDisplayByKey.get(k) || k),
    };
  };

  const toggleBimsfDiscipline = async (
    panelKey: string,
    disc: DisciplineKey,
    enabled: boolean,
    focus = true
  ) => {
    let set = bimsfChecked.get(panelKey);
    if (!set) {
      set = new Set();
      bimsfChecked.set(panelKey, set);
    }
    if (enabled) set.add(disc);
    else set.delete(disc);
    if (!set.size) bimsfChecked.delete(panelKey);
    syncBimsfCheckboxUi();
    await applyBimsfCheckedSelection(focus);
  };

  /** Clicking panel name selects all available disciplines for that panel. */
  const selectBimsfPanelAllDisciplines = async (panelKey: string, exclusive = true) => {
    if (exclusive) {
      bimsfChecked.clear();
      bimsfNeighborFocusKey = null;
      bimsfConnectorFocusKeys.clear();
    }
    const available = getDisciplinesForPanel(panelKey);
    bimsfChecked.set(panelKey, new Set(available));
    syncBimsfCheckboxUi();
    await applyBimsfCheckedSelection(true);
  };

  /** Architecture browser views / pseudo-panels (ACP cladding, doors & windows). */
  const highlightArchitecturalLayer = async (
    layer: 'acp' | 'doorsWindows',
    exclusive = true
  ) => {
    const panelKey = layer === 'acp' ? 'acp' : 'doors_windows';
    await selectBimsfPanelAllDisciplines(panelKey, exclusive);
  };

  /** Foundation → per floor: LB/NLB → CD → FT → … */
  const isFoundationPanelKey = (key: string): boolean => {
    return isFoundationMark(bimsfDisplayByKey.get(key) || key || '');
  };

  /** IfcFooting / "Footing wall" / Wall Foundation — keep visible for the whole sequence. */
  const collectFoundationGeometryIds = async (
    model: FRAGS.FragmentsModel
  ): Promise<Set<number>> => {
    const found = new Set<number>();
    try {
      const byCat = await model.getItemsOfCategories([/IFCFOOTING/i, /IFCFOUNDATION/i]);
      for (const ids of Object.values(byCat || {})) {
        for (const id of ids || []) found.add(Number(id));
      }
    } catch {
      /* optional */
    }
    const queries = [
      { name: /^Name$/i, value: /footing/i },
      { name: /^ObjectType$/i, value: /footing/i },
      { name: /^Name$/i, value: /foundation/i },
      { name: /^ObjectType$/i, value: /foundation/i },
      { name: /^Name$/i, value: /^IfcFooting/i },
    ];
    for (const q of queries) {
      try {
        const ids = await model.getItemsByQuery({
          attributes: { aggregation: 'inclusive', queries: [q] },
        });
        for (const id of ids || []) found.add(Number(id));
      } catch {
        /* attr missing */
      }
    }
    if (found.size) {
      try {
        const children = await model.getItemsChildren([...found]);
        for (const id of children || []) found.add(Number(id));
      } catch {
        /* optional */
      }
    }
    return found;
  };

  /** IfcDoor / IfcWindow — used for layer filters and browser highlight (not install sequence). */
  const collectDoorWindowGeometryIds = async (
    model: FRAGS.FragmentsModel
  ): Promise<Set<number>> => {
    const found = new Set<number>();
    try {
      const byCat = await model.getItemsOfCategories([
        /IFCDOOR/i,
        /IFCWINDOW/i,
        /DOORSTANDARDCASE/i,
        /WINDOWSTANDARDCASE/i,
      ]);
      for (const ids of Object.values(byCat || {})) {
        for (const id of ids || []) found.add(Number(id));
      }
    } catch {
      /* optional */
    }
    const queries = [
      { name: /^Name$/i, value: /^IfcDoor/i },
      { name: /^Name$/i, value: /^IfcWindow/i },
      { name: /^Name$/i, value: /^Door:/i },
      { name: /^Name$/i, value: /^Window:/i },
      { name: /^ObjectType$/i, value: /Door|Window/i },
    ];
    for (const q of queries) {
      try {
        const ids = await model.getItemsByQuery({
          attributes: { aggregation: 'inclusive', queries: [q] },
        });
        for (const id of ids || []) found.add(Number(id));
      } catch {
        /* attr missing */
      }
    }
    if (found.size) {
      try {
        const children = await model.getItemsChildren([...found]);
        for (const id of children || []) found.add(Number(id));
      } catch {
        /* optional */
      }
    }
    return found;
  };

  /** Structure / Architecture floor slabs — keep visible during install sequence. */
  const collectFloorSlabGeometryIds = async (
    model: FRAGS.FragmentsModel
  ): Promise<Set<number>> => {
    const found = new Set<number>();
    try {
      const byCat = await model.getItemsOfCategories([/IFCSLAB/i, /SLABSTANDARDCASE/i]);
      for (const ids of Object.values(byCat || {})) {
        for (const id of ids || []) found.add(Number(id));
      }
    } catch {
      /* optional */
    }
    const queries = [
      { name: /^Name$/i, value: /^Floor:/i },
      { name: /^Name$/i, value: /^Floor\b/i },
      { name: /^Name$/i, value: /^IfcSlab/i },
      { name: /^Name$/i, value: /Generic 150mm/i },
      { name: /^ObjectType$/i, value: /Slab/i },
      { name: /^ObjectType$/i, value: /Floor/i },
    ];
    for (const q of queries) {
      try {
        const ids = await model.getItemsByQuery({
          attributes: { aggregation: 'inclusive', queries: [q] },
        });
        for (const id of ids || []) found.add(Number(id));
      } catch {
        /* attr missing */
      }
    }
    if (found.size) {
      try {
        const children = await model.getItemsChildren([...found]);
        for (const id of children || []) found.add(Number(id));
      } catch {
        /* optional */
      }
    }
    return found;
  };

  /** Foundation footings + concrete floor slabs — always kept visible in install sequence. */
  const installPersistentIdsByModel = new Map<string, number[]>();

  const collectPersistentInstallGeometryIds = async (
    modelId: string,
    model: FRAGS.FragmentsModel
  ): Promise<number[]> => {
    const cached = installPersistentIdsByModel.get(modelId);
    if (cached) return cached;
    // Footings and floor slabs live on the structure model only — never force MEP/arch geometry visible.
    if (modelDisciplineById.get(modelId) !== 'structure') {
      installPersistentIdsByModel.set(modelId, []);
      return [];
    }
    const foundationIds = await collectFoundationGeometryIds(model);
    const floorSlabIds = await collectFloorSlabGeometryIds(model);
    const ids = [...new Set([...foundationIds, ...floorSlabIds])];
    installPersistentIdsByModel.set(modelId, ids);
    return ids;
  };

  const ensurePersistentInstallGeometryVisible = async () => {
    for (const [modelId, model] of models.entries()) {
      if (modelDisciplineById.get(modelId) !== 'structure') continue;
      const ids = await collectPersistentInstallGeometryIds(modelId, model);
      if (!ids.length) continue;
      await setModelIdsVisible(modelId, ids, true);
    }
    try {
      await fragments.update(true);
    } catch {
      /* optional */
    }
  };

  /** Floor/footing ids must never be hidden during install — otherwise they flicker every step. */
  const excludePersistentInstallIds = async (
    modelId: string,
    ids: number[]
  ): Promise<number[]> => {
    if (!ids.length) return ids;
    const model = models.get(modelId);
    if (!model || modelDisciplineById.get(modelId) !== 'structure') return ids;
    const persistent = await collectPersistentInstallGeometryIds(modelId, model);
    if (!persistent.length) return ids;
    const blocked = new Set(persistent);
    return ids.filter((id) => !blocked.has(id));
  };

  /** Last panel index whose visibility was applied (for incremental next/prev). */
  let installAppliedVisibilityIndex = -1;

  const isFloorTrussPanelKey = (key: string): boolean => {
    const name = (bimsfDisplayByKey.get(key) || key || '').toLowerCase().trim();
    return /^ft[-_]?\d/i.test(name) || /^ft[-_]/i.test(name);
  };

  const isInstallPanelMarkKey = (key: string): boolean => {
    if (isFoundationPanelKey(key) || isFloorTrussPanelKey(key)) return true;
    const name = (bimsfDisplayByKey.get(key) || key || '').toLowerCase().trim();
    return /^[a-z]{1,4}[-_]?\d{1,8}(?:-\d+)?$/i.test(name);
  };

  /**
   * Install sort key from BIMSF mark:
   *   LB1001 / NLB1002 → floor 1, kind LB
   *   CD-1001          → floor 1, kind CD
   *   FT-2001          → floor 2, kind FT
   * Floor = thousands digit of the number (1001→1, 2001→2).
   */
  const parseInstallSortKey = (
    key: string
  ): { floor: number; kind: number; seq: number; name: string } => {
    const name = (bimsfDisplayByKey.get(key) || key || '').toLowerCase().trim();
    if (isFoundationPanelKey(key)) {
      return { floor: 0, kind: -1, seq: 0, name };
    }

    // kind: 0 = LB/NLB/ELB (walls), 1 = CD, 2 = FT (trusses), 3 = other
    let kind = 3;
    let rest = name;
    if (/^nlb[-_]?/i.test(name)) {
      kind = 0;
      rest = name.replace(/^nlb[-_]?/i, '');
    } else if (/^elb[-_]?/i.test(name)) {
      kind = 0;
      rest = name.replace(/^elb[-_]?/i, '');
    } else if (/^lb[-_]?/i.test(name)) {
      kind = 0;
      rest = name.replace(/^lb[-_]?/i, '');
    } else if (/^cd[-_]?/i.test(name)) {
      kind = 1;
      rest = name.replace(/^cd[-_]?/i, '');
    } else if (/^ft[-_]?/i.test(name)) {
      kind = 2;
      rest = name.replace(/^ft[-_]?/i, '');
    } else if (/^rt[-_]?/i.test(name)) {
      kind = 3;
      rest = name.replace(/^rt[-_]?/i, '');
    } else {
      const levelWord = name.match(/level\s*(\d+)/i);
      if (levelWord) {
        return {
          floor: parseInt(levelWord[1], 10),
          kind: 3,
          seq: 0,
          name,
        };
      }
    }

    const digits = rest.replace(/\D/g, '');
    const seq = digits ? parseInt(digits, 10) : 0;
    let floor = 0;
    if (seq >= 1000) floor = Math.floor(seq / 1000);
    else if (seq >= 100) floor = Math.floor(seq / 100);
    else if (seq > 0 && seq < 100) floor = 1; // bare small ids → treat as floor 1

    return { floor: floor || 1, kind, seq, name };
  };

  const compareInstallPanelOrder = (aKey: string, bKey: string): number => {
    const a = parseInstallSortKey(aKey);
    const b = parseInstallSortKey(bKey);
    if (a.floor !== b.floor) return a.floor - b.floor;
    if (a.kind !== b.kind) return a.kind - b.kind;
    if (a.seq !== b.seq) return a.seq - b.seq;
    return a.name.localeCompare(b.name, undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  };

  const buildInstallSequenceKeys = (): string[] => {
    const all = [...bimsfIndex.keys()].filter((k) => {
      const byModel = bimsfIndex.get(k);
      if (!byModel?.size) return false;
      for (const ids of byModel.values()) {
        if (ids.length) return true;
      }
      return false;
    });

    const keys = all.filter((k) => {
      if (isBimsfConnectorKey(k)) return false;
      if (isFoundationPanelKey(k) || isFloorTrussPanelKey(k) || isInstallPanelMarkKey(k)) {
        return true;
      }
      return getDisciplinesForPanel(k).has('structure');
    });

    const finalKeys = keys.length ? keys : all.filter((k) => !isBimsfConnectorKey(k));
    finalKeys.sort(compareInstallPanelOrder);
    return finalKeys;
  };

  const collectInstallIdsByModel = () => {
    installAllIdsByModel.clear();
    for (const [panelKey, byModel] of bimsfIndex.entries()) {
      // Connectors are revealed per-step via syncInstallConnectorsUpTo
      if (isBimsfConnectorKey(panelKey)) continue;
      for (const [modelId, ids] of byModel) {
        const list = installAllIdsByModel.get(modelId) || [];
        list.push(...ids);
        installAllIdsByModel.set(modelId, list);
      }
    }
    for (const [modelId, ids] of installAllIdsByModel) {
      installAllIdsByModel.set(modelId, [...new Set(ids)]);
    }
  };

  const excludeHiddenLayerIds = (modelId: string, ids: number[]): number[] => {
    let hidden: Set<number> | null = null;
    for (const layer of Object.keys(hideLayerState) as Array<keyof typeof hideLayerState>) {
      if (!hideLayerState[layer]) continue;
      const layerIds = hideLayerIds[layer]?.get(modelId);
      if (!layerIds?.length) continue;
      if (!hidden) hidden = new Set();
      for (const id of layerIds) hidden.add(id);
    }
    if (!hidden?.size) return ids;
    return ids.filter((id) => !hidden!.has(id));
  };

  const setBimsfPanelVisible = async (panelKey: string, visible: boolean) => {
    const byModel = bimsfIndex.get(panelKey);
    if (!byModel) return;
    const foundationOnly = visible && isFoundationPanelKey(panelKey);
    for (const [modelId, ids] of byModel) {
      const model = models.get(modelId);
      if (!model || !ids.length) continue;
      const disc = modelDisciplineById.get(modelId);
      if (visible) {
        if (foundationOnly && disc && disc !== 'structure') continue;
        if (disc && !disciplineVisible[disc]) continue;
      }
      let toApply = visible ? excludeHiddenLayerIds(modelId, ids) : ids;
      if (!visible) toApply = await excludePersistentInstallIds(modelId, toApply);
      if (!toApply.length) continue;
      const CHUNK = 800;
      for (let i = 0; i < toApply.length; i += CHUNK) {
        await model.setVisible(toApply.slice(i, i + CHUNK), visible);
      }
    }
  };

  const setAllInstallPanelsVisible = async (visible: boolean) => {
    for (const [modelId, ids] of installAllIdsByModel) {
      const model = models.get(modelId);
      if (!model || !ids.length) continue;
      const toApply = visible ? ids : await excludePersistentInstallIds(modelId, ids);
      if (!toApply.length) continue;
      const CHUNK = 800;
      for (let i = 0; i < toApply.length; i += CHUNK) {
        await model.setVisible(toApply.slice(i, i + CHUNK), visible);
      }
    }
  };

  const gatherLocalIdsForPanels = (keys: string[]): number[] => {
    const out: number[] = [];
    for (const key of keys) {
      const byModel = bimsfIndex.get(key);
      if (!byModel) continue;
      for (const ids of byModel.values()) out.push(...ids);
    }
    return out;
  };

  let installCurrentDetails: {
    key: string;
    display: string;
    container: string;
    elementCount: number;
    structureCount: number;
    mepCount: number;
    architectureCount: number;
    disciplines: string[];
    sizeLabel: string | null;
    adjacentCount: number;
    adjacentNames: string[];
    pallet: string | null;
    material: string | null;
    weight: string | null;
    location: string | null;
    objectType: string | null;
    floor: number;
    connectors: { total: number; byMark: Record<string, number> };
  } | null = null;

  const buildInstallConnectorCaches = async () => {
    installConnectorCache.clear();
    installAllConnectorIdsByModel.clear();
    installProjectConnectorTotals = getProjectConnectorTotals();

    // Collect every connector localId (structure) for hide/show
    for (const [cKey, cByModel] of bimsfIndex.entries()) {
      if (!isBimsfConnectorKey(cKey)) continue;
      for (const [modelId, ids] of cByModel) {
        if (modelDisciplineById.get(modelId) !== 'structure') continue;
        const list = installAllConnectorIdsByModel.get(modelId) || [];
        list.push(...ids);
        installAllConnectorIdsByModel.set(modelId, list);
      }
    }
    for (const [modelId, ids] of installAllConnectorIdsByModel) {
      installAllConnectorIdsByModel.set(modelId, [...new Set(ids)]);
    }

    for (const panelKey of installSequenceKeys) {
      try {
        const linked = await findConnectedConnectorLocalIds(panelKey);
        installConnectorCache.set(panelKey, {
          byModel: linked.byModel,
          byMark: linked.byMark,
          count: linked.count,
        });
      } catch (e) {
        console.warn('connector cache for', panelKey, e);
        installConnectorCache.set(panelKey, {
          byModel: new Map(),
          byMark: {},
          count: 0,
        });
      }
    }

    // Aggregate connectors per floor (foundation = 0)
    const levelMap = new Map<number, Record<string, number>>();
    for (const panelKey of installSequenceKeys) {
      const floor = isFoundationPanelKey(panelKey) ? 0 : parseInstallSortKey(panelKey).floor;
      const cached = installConnectorCache.get(panelKey);
      if (!cached?.count) continue;
      let bag = levelMap.get(floor);
      if (!bag) {
        bag = {};
        levelMap.set(floor, bag);
      }
      for (const [mark, n] of Object.entries(cached.byMark)) {
        bag[mark] = (bag[mark] || 0) + n;
      }
    }
    installLevelConnectorTotals = [...levelMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([floor, byMark]) => ({
        floor,
        label: floor <= 0 ? 'Foundation' : `Level ${floor}`,
        total: Object.values(byMark).reduce((s, n) => s + n, 0),
        byMark,
      }));
  };

  const setAllConnectorsVisible = async (visible: boolean) => {
    for (const [modelId, ids] of installAllConnectorIdsByModel) {
      await setModelIdsVisible(modelId, ids, visible);
    }
  };

  const syncInstallConnectorsUpTo = async (index: number) => {
    // Hide all connectors, then reveal those attached to panels 0..index
    await setAllConnectorsVisible(false);
    const shown = new Map<string, Set<number>>();
    for (let i = 0; i <= index && i < installSequenceKeys.length; i++) {
      const cached = installConnectorCache.get(installSequenceKeys[i]);
      if (!cached) continue;
      for (const [modelId, ids] of cached.byModel) {
        let set = shown.get(modelId);
        if (!set) {
          set = new Set();
          shown.set(modelId, set);
        }
        for (const id of ids) set.add(id);
      }
    }
    for (const [modelId, set] of shown) {
      await setModelIdsVisible(modelId, [...set], true);
    }
  };

  const hashInstallKey = (value: string): number => {
    let h = 2166136261;
    for (let i = 0; i < value.length; i++) {
      h ^= value.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };

  /** Fill missing BIMSF metadata with stage-specific presentation values. Real fields win. */
  const fillInstallPresentationGaps = (details: NonNullable<typeof installCurrentDetails>) => {
    const sort = parseInstallSortKey(details.key);
    const h = hashInstallKey(details.key);
    const seqIdx = Math.max(0, installSequenceKeys.indexOf(details.key));
    const floor = Number.isFinite(details.floor)
      ? details.floor
      : isFoundationPanelKey(details.key)
        ? 0
        : sort.floor;
    const grids = 'ABCDEFGH';
    const gridA = `${grids[h % grids.length]}${(h % 9) + 1}`;
    const gridB = `${grids[(h >> 4) % grids.length]}${(((h >> 8) % 9) + 1)}`;

    const mockPallet = `UQ-${String(Math.max(0, floor)).padStart(2, '0')}-${String(seqIdx + 1).padStart(3, '0')}`;
    const mockLocation =
      floor <= 0
        ? `Foundation · Grid ${gridA}–${gridB}`
        : `Level ${floor} · Grid ${gridA}–${gridB}`;
    const mockMaterial =
      sort.kind === -1
        ? 'C40/50 reinforced concrete'
        : sort.kind === 0
          ? '1.2 mm G550 cold-formed steel'
          : sort.kind === 1
            ? 'CFS cassette + 18 mm OSB'
            : sort.kind === 2
              ? 'Cold-formed steel floor truss'
              : details.disciplines.includes('mep')
                ? 'Galvanised steel + copper'
                : 'Light-gauge steel framing';
    const baseWeight =
      sort.kind === -1 ? 1850 : sort.kind === 0 ? 118 : sort.kind === 1 ? 96 : sort.kind === 2 ? 214 : 72;
    const mockWeight = `${baseWeight + (h % 40) + Math.max(0, details.elementCount) * 2} kg`;
    const mockType =
      sort.kind === -1
        ? 'Foundation pad'
        : sort.kind === 0
          ? /^nlb/i.test(sort.name)
            ? 'Non-loadbearing wall panel'
            : /^elb/i.test(sort.name)
              ? 'External wall panel'
              : 'Loadbearing wall panel'
          : sort.kind === 1
            ? 'Ceiling deck cassette'
            : sort.kind === 2
              ? 'Floor truss panel'
              : 'Prefabricated install panel';
    const mockSize =
      sort.kind === -1
        ? `${(4.2 + (h % 8) * 0.15).toFixed(2)} × ${(3.6 + ((h >> 3) % 6) * 0.15).toFixed(2)} × 0.45 m`
        : sort.kind === 0
          ? `${(2.4 + (h % 5) * 0.3).toFixed(2)} × 2.85 × 0.14 m`
          : sort.kind === 1
            ? `${(3.6 + (h % 4) * 0.3).toFixed(2)} × ${(1.2 + ((h >> 2) % 3) * 0.3).toFixed(2)} × 0.18 m`
            : sort.kind === 2
              ? `${(4.8 + (h % 6) * 0.2).toFixed(2)} × 0.36 × 0.28 m`
              : `${(2.1 + (h % 4) * 0.3).toFixed(2)} × ${(1.2 + ((h >> 4) % 3) * 0.3).toFixed(2)} × 0.12 m`;

    let adjacentNames = details.adjacentNames;
    if (!adjacentNames.length && installSequenceKeys.length) {
      const names: string[] = [];
      for (const neighborKey of [
        installSequenceKeys[seqIdx - 2],
        installSequenceKeys[seqIdx - 1],
        installSequenceKeys[seqIdx + 1],
      ]) {
        if (neighborKey) names.push(bimsfDisplayByKey.get(neighborKey) || neighborKey);
      }
      adjacentNames = names;
    }

    details.pallet = details.pallet || mockPallet;
    details.material = details.material || mockMaterial;
    details.weight = details.weight || mockWeight;
    details.location = details.location || mockLocation;
    details.objectType = details.objectType || mockType;
    details.sizeLabel = details.sizeLabel || mockSize;
    details.adjacentNames = adjacentNames;
    details.adjacentCount = details.adjacentCount || adjacentNames.length;
    if (!details.connectors?.total) {
      const clip = 4 + (h % 5);
      const bolt = 2 + ((h >> 3) % 4);
      const hold = 1 + (h % 3);
      details.connectors = {
        total: clip + bolt + hold,
        byMark: {
          'Clip Angle': clip,
          'Anchor Bolt': bolt,
          'Hold Down': hold,
        },
      };
    }
    return details;
  };

  const buildInstallPanelDetails = async (panelKey: string) => {
    const display = bimsfDisplayByKey.get(panelKey) || panelKey;
    const byModel = bimsfIndex.get(panelKey);
    let structureCount = 0;
    let mepCount = 0;
    let architectureCount = 0;
    let elementCount = 0;
    if (byModel) {
      for (const [modelId, ids] of byModel) {
        const n = ids.length;
        elementCount += n;
        const disc = modelDisciplineById.get(modelId);
        if (disc === 'structure') structureCount += n;
        else if (disc === 'mep') mepCount += n;
        else if (disc === 'architecture') architectureCount += n;
      }
    }

    const disciplines = [...getDisciplinesForPanel(panelKey)];
    let sizeLabel: string | null = null;
    try {
      const box = await ensureBimsfPanelBounds(panelKey);
      if (box && !box.isEmpty()) {
        const s = new THREE.Vector3();
        box.getSize(s);
        sizeLabel = `${s.x.toFixed(2)} × ${s.y.toFixed(2)} × ${s.z.toFixed(2)} m`;
      }
    } catch {
      /* ignore */
    }

    let adjacentNames: string[] = [];
    let adjacentCount = 0;
    try {
      const neighbors = await findAdjacentBimsfPanels(panelKey);
      adjacentCount = neighbors.length;
      adjacentNames = neighbors
        .slice(0, 6)
        .map((k) => bimsfDisplayByKey.get(k) || k);
    } catch {
      /* ignore */
    }

    let pallet: string | null = null;
    let material: string | null = null;
    let weight: string | null = null;
    let location: string | null = null;
    let objectType: string | null = null;
    try {
      const cache: Map<string, any> | undefined = (globalThis as any).__uqPanelDataCache;
      const want = panelKey.toLowerCase();
      if (cache) {
        for (const p of cache.values()) {
          if (!p) continue;
          const meta =
            p.metadata && typeof p.metadata === 'object' ? (p.metadata as Record<string, any>) : {};
          const candidates = [
            meta.BIMSF_Container,
            meta.bimsf,
            meta.mark,
            meta.Mark,
            p.tag,
            p.name,
          ]
            .filter(Boolean)
            .map((x) => normalizeBimsfId(String(x)).toLowerCase());
          if (!candidates.includes(want)) continue;
          pallet = meta.pallet || meta.Pallet || meta.palletId || meta.PalletId || null;
          if (pallet) pallet = String(pallet);
          material = p.material ? String(p.material) : meta.material ? String(meta.material) : null;
          const w =
            typeof p.weight === 'number' ? p.weight : typeof meta.weight === 'number' ? meta.weight : null;
          weight = w != null ? `${w} kg` : null;
          location = p.location
            ? String(p.location)
            : meta.storeyName
              ? String(meta.storeyName)
              : null;
          objectType = p.objectType
            ? String(p.objectType)
            : meta.objectType
              ? String(meta.objectType)
              : null;
          break;
        }
      }
    } catch {
      /* ignore */
    }

    const conn = installConnectorCache.get(panelKey);
    const sort = parseInstallSortKey(panelKey);

    return fillInstallPresentationGaps({
      key: panelKey,
      display,
      container: display,
      elementCount,
      structureCount,
      mepCount,
      architectureCount,
      disciplines,
      sizeLabel,
      adjacentCount,
      adjacentNames,
      pallet,
      material,
      weight,
      location,
      objectType,
      floor: isFoundationPanelKey(panelKey) ? 0 : sort.floor,
      connectors: {
        total: conn?.count || 0,
        byMark: conn?.byMark || {},
      },
    });
  };

  const getInstallSequenceState = () => {
    const panelCount = installSequenceKeys.length;
    const isComplete = panelCount > 0 && installSequenceIndex >= panelCount;
    const total = panelCount > 0 ? panelCount + 1 : 0;
    const index = isComplete ? panelCount : installSequenceIndex;
    const key = isComplete ? '__complete__' : installSequenceKeys[index] || '';
    const steps = installSequenceKeys.map((k) => ({
      key: k,
      display: bimsfDisplayByKey.get(k) || k,
    }));
    const previous = isComplete
      ? steps.slice(Math.max(0, panelCount - 3), panelCount)
      : steps.slice(Math.max(0, index - 3), index);
    const upcoming = isComplete
      ? []
      : [
          ...steps.slice(index + 1, index + 4),
          ...(index >= panelCount - 1
            ? [{ key: '__complete__', display: 'Complete building' }]
            : []),
        ].slice(0, 3);
    const currentFloor = !isComplete && key
      ? isFoundationPanelKey(key)
        ? 0
        : parseInstallSortKey(key).floor
      : 0;
    const levelConnectors =
      installLevelConnectorTotals.find((l) => l.floor === currentFloor) || null;

    return {
      active: installSequenceActive,
      playing: installPlaying,
      isComplete,
      index,
      total,
      key,
      display: isComplete
        ? 'Complete building'
        : key
          ? bimsfDisplayByKey.get(key) || key
          : '',
      isFirst: index <= 0,
      isLast: isComplete,
      steps,
      previous,
      upcoming,
      current: installCurrentDetails,
      connectorsProject: installProjectConnectorTotals.length
        ? installProjectConnectorTotals
        : [
            { mark: 'Clip Angle', count: Math.max(24, installSequenceKeys.length * 4) },
            { mark: 'Anchor Bolt', count: Math.max(12, installSequenceKeys.length * 2) },
            { mark: 'Hold Down', count: Math.max(8, installSequenceKeys.length) },
          ],
      connectorsLevel: levelConnectors,
      connectorsLevels: installLevelConnectorTotals,
    };
  };

  const setModelIdsVisible = async (modelId: string, ids: number[], visible: boolean) => {
    const model = models.get(modelId);
    if (!model || !ids.length) return;
    const toApply =
      !visible && installSequenceActive
        ? await excludePersistentInstallIds(modelId, ids)
        : ids;
    if (!toApply.length) return;
    const CHUNK = 800;
    for (let i = 0; i < toApply.length; i += CHUNK) {
      await model.setVisible(toApply.slice(i, i + CHUNK), visible);
    }
  };

  /** Hide everything that is not part of the install sequence (site context, etc.). */
  const hideNonSequenceGeometry = async () => {
    installOtherIdsByModel.clear();
    for (const [modelId, model] of models.entries()) {
      let geomIds: number[] = [];
      try {
        if (typeof (model as any).getItemsIdsWithGeometry === 'function') {
          geomIds = await (model as any).getItemsIdsWithGeometry();
        } else {
          const items = await model.getItemsWithGeometry();
          geomIds = (items || [])
            .map((g: any) => (typeof g === 'number' ? g : g?.localId))
            .filter((id: any) => Number.isFinite(Number(id)))
            .map(Number);
        }
      } catch {
        continue;
      }
      const installSet = new Set(installAllIdsByModel.get(modelId) || []);
      const foundationIds =
        modelDisciplineById.get(modelId) === 'structure'
          ? await collectFoundationGeometryIds(model)
          : new Set<number>();
      const floorSlabIds =
        modelDisciplineById.get(modelId) === 'structure'
          ? await collectFloorSlabGeometryIds(model)
          : new Set<number>();
      // Hide ACP, doors, windows, site context, etc. — only sequence panels + footing + floor slabs stay
      const other = geomIds.filter(
        (id) =>
          !installSet.has(id) &&
          !foundationIds.has(id) &&
          !floorSlabIds.has(id)
      );
      if (!other.length) continue;
      installOtherIdsByModel.set(modelId, other);
      await setModelIdsVisible(modelId, other, false);
    }
  };

  const restoreNonSequenceGeometry = async (keepCache = false) => {
    for (const [modelId, ids] of installOtherIdsByModel) {
      await setModelIdsVisible(modelId, ids, true);
    }
    if (!keepCache) installOtherIdsByModel.clear();
  };

  const hideCachedNonSequenceGeometry = async () => {
    if (!installOtherIdsByModel.size) {
      await hideNonSequenceGeometry();
      return;
    }
    for (const [modelId, ids] of installOtherIdsByModel) {
      await setModelIdsVisible(modelId, ids, false);
    }
  };

  /** Foundation step = structure only; later steps follow ARCH/MEP/STR toolbar toggles. */
  const syncInstallDisciplineMaskForStep = async (stepIndex: number) => {
    const panelKey = installSequenceKeys[stepIndex];
    const foundationStep = panelKey ? isFoundationPanelKey(panelKey) : stepIndex === 0;
    for (const [modelId, disc] of modelDisciplineById) {
      const model = models.get(modelId);
      if (!model?.object) continue;
      if (foundationStep) {
        model.object.visible = disc === 'structure';
      } else {
        model.object.visible = disciplineVisible[disc];
      }
    }
  };

  const syncInstallVisibilityUpTo = async (index: number, forceFull = false) => {
    if (
      !forceFull &&
      installAppliedVisibilityIndex >= 0 &&
      index !== installAppliedVisibilityIndex
    ) {
      if (index > installAppliedVisibilityIndex) {
        for (let i = installAppliedVisibilityIndex + 1; i <= index; i++) {
          await setBimsfPanelVisible(installSequenceKeys[i], true);
        }
      } else {
        for (let i = index + 1; i <= installAppliedVisibilityIndex; i++) {
          await setBimsfPanelVisible(installSequenceKeys[i], false);
        }
      }
      installAppliedVisibilityIndex = index;
      return;
    }
    for (let i = 0; i < installSequenceKeys.length; i++) {
      await setBimsfPanelVisible(installSequenceKeys[i], i <= index);
    }
    installAppliedVisibilityIndex = index;
  };

  /** Fast step: show panels up to index with metallic / MEP colours. Camera stays put. */
  const applyInstallStep = async (index: number, opts?: { forceFullVisibility?: boolean }) => {
    await syncInstallDisciplineMaskForStep(index);
    await syncInstallVisibilityUpTo(index, !!opts?.forceFullVisibility);
    await syncInstallConnectorsUpTo(index);

    const highlights: {
      modelId: string;
      ids: number[];
      style: 'structure' | 'mep' | 'default' | 'neighbor' | 'connector';
    }[] = [];

    for (let i = 0; i <= index && i < installSequenceKeys.length; i++) {
      const panelKey = installSequenceKeys[i];
      const byModel = bimsfIndex.get(panelKey);
      if (!byModel) continue;
      const foundationOnly = isFoundationPanelKey(panelKey);
      for (const [modelId, ids] of byModel) {
        const disc = modelDisciplineById.get(modelId);
        if (disc && !disciplineVisible[disc]) continue;
        if (foundationOnly && disc && disc !== 'structure') continue;
        highlights.push({
          modelId,
          ids,
          style: disc ? styleForDiscipline(disc) : 'default',
        });
      }
      const conn = installConnectorCache.get(panelKey);
      if (conn?.byModel) {
        for (const [modelId, ids] of conn.byModel) {
          if (ids.length) highlights.push({ modelId, ids, style: 'connector' });
        }
      }
    }

    // Apply colours only on visible panels — no ghosting (other geometry is hidden)
    const resetTasks: Promise<any>[] = [];
    for (const [, m] of models.entries()) resetTasks.push(m.resetHighlight(undefined));
    await Promise.all(resetTasks);

    const merged = mergeHighlightEntries(highlights);
    for (const entry of merged) {
      const targetModel = models.get(entry.modelId);
      if (!targetModel || !entry.ids.length) continue;
      const style = entry.style || 'default';

      if (style === 'connector') {
        await targetModel.highlight(entry.ids, {
          color: new THREE.Color(BIMSF_CONNECTOR_COLOR),
          opacity: 1,
          transparent: false,
          renderedFaces: FRAGS.RenderedFaces.TWO,
        });
      } else if (style === 'structure') {
        await targetModel.highlight(entry.ids, {
          color: new THREE.Color(STEEL_SELECT_COLOR),
          opacity: 1,
          transparent: false,
          renderedFaces: FRAGS.RenderedFaces.TWO,
          customId: BIMSF_STAINLESS_ID,
        } as any);
      } else if (style === 'mep') {
        const revitColors = revitColorByModel.get(entry.modelId);
        const byColor = new Map<string, number[]>();
        const unmapped: number[] = [];
        for (const localId of entry.ids) {
          const hex = revitColors?.get(localId);
          if (hex) {
            const list = byColor.get(hex) || [];
            list.push(localId);
            byColor.set(hex, list);
          } else {
            unmapped.push(localId);
          }
        }
        for (const [hex, colorIds] of byColor) {
          await targetModel.highlight(colorIds, {
            color: new THREE.Color(hex),
            opacity: 1,
            transparent: false,
            renderedFaces: FRAGS.RenderedFaces.TWO,
          });
        }
        if (unmapped.length) {
          await targetModel.highlight(unmapped, {
            color: new THREE.Color(MEP_SELECT_FALLBACK),
            opacity: 1,
            transparent: false,
            renderedFaces: FRAGS.RenderedFaces.TWO,
          });
        }
      } else {
        await targetModel.highlight(entry.ids, {
          color: new THREE.Color(DEFAULT_SELECT_COLOR),
          opacity: 1,
          transparent: false,
          renderedFaces: FRAGS.RenderedFaces.TWO,
        });
      }
    }

    await fragments.update(true);
    // Do not reapply hide-layers / re-force floor here — that made the slab flicker every Next.

    const key = installSequenceKeys[index];
    if (key) {
      try {
        installCurrentDetails = await buildInstallPanelDetails(key);
      } catch (e) {
        console.warn('buildInstallPanelDetails:', e);
        const conn = installConnectorCache.get(key);
        installCurrentDetails = fillInstallPresentationGaps({
          key,
          display: bimsfDisplayByKey.get(key) || key,
          container: bimsfDisplayByKey.get(key) || key,
          elementCount: 0,
          structureCount: 0,
          mepCount: 0,
          architectureCount: 0,
          disciplines: [...getDisciplinesForPanel(key)],
          sizeLabel: null,
          adjacentCount: 0,
          adjacentNames: [],
          pallet: null,
          material: null,
          weight: null,
          location: null,
          objectType: null,
          floor: isFoundationPanelKey(key) ? 0 : parseInstallSortKey(key).floor,
          connectors: {
            total: conn?.count || 0,
            byMark: conn?.byMark || {},
          },
        });
      }
    } else {
      installCurrentDetails = null;
    }
  };

  const enterInstallSequence = async () => {
    const keys = buildInstallSequenceKeys();
    if (!keys.length) {
      return { ok: false as const, error: 'No BIMSF panels found to sequence', ...getInstallSequenceState() };
    }

    installSequenceKeys = keys;
    installSequenceIndex = 0;
    installAppliedVisibilityIndex = -1;
    installSequenceActive = true;
    bimsfChecked.clear();
    bimsfNeighborFocusKey = null;
    lastFragmentHighlight = [];
    collectInstallIdsByModel();

    // Blank the viewport first so the user doesn't watch thousands of items vanish one-by-one
    for (const model of models.values()) {
      if (model?.object) model.object.visible = false;
    }
    try {
      await fragments.update(true);
    } catch {
      /* optional */
    }

    await hideNonSequenceGeometry();
    await setAllInstallPanelsVisible(false);
    // Warm persistent floor/footing cache before first reveal
    for (const [modelId, model] of models.entries()) {
      if (modelDisciplineById.get(modelId) === 'structure') {
        await collectPersistentInstallGeometryIds(modelId, model);
      }
    }
    await ensurePersistentInstallGeometryVisible();
    await buildInstallConnectorCaches();
    await applyInstallStep(0, { forceFullVisibility: true });

    const state = getInstallSequenceState();
    try {
      window.dispatchEvent(new CustomEvent('uniqube-install-sequence', { detail: state }));
    } catch {
      /* ignore */
    }
    return { ok: true as const, ...state };
  };

  const highlightInstallPanelFast = async (panelKey: string) => {
    const byModel = bimsfIndex.get(panelKey);
    const foundationOnly = isFoundationPanelKey(panelKey);
    if (byModel) {
      for (const [modelId, rawIds] of byModel) {
        const model = models.get(modelId);
        const disc = modelDisciplineById.get(modelId);
        if (disc && !disciplineVisible[disc]) continue;
        if (foundationOnly && disc && disc !== 'structure') continue;
        const ids = excludeHiddenLayerIds(modelId, rawIds);
        if (!model || !ids.length) continue;
        const style = disc ? styleForDiscipline(disc) : 'default';
        if (style === 'structure') {
          await model.highlight(ids, {
            color: new THREE.Color(STEEL_SELECT_COLOR),
            opacity: 1,
            transparent: false,
            renderedFaces: FRAGS.RenderedFaces.TWO,
            customId: BIMSF_STAINLESS_ID,
          } as any);
        } else if (style === 'mep') {
          const revitColors = revitColorByModel.get(modelId);
          const byColor = new Map<string, number[]>();
          const unmapped: number[] = [];
          for (const localId of ids) {
            const hex = revitColors?.get(localId);
            if (hex) {
              const list = byColor.get(hex) || [];
              list.push(localId);
              byColor.set(hex, list);
            } else {
              unmapped.push(localId);
            }
          }
          for (const [hex, colorIds] of byColor) {
            await model.highlight(colorIds, {
              color: new THREE.Color(hex),
              opacity: 1,
              transparent: false,
              renderedFaces: FRAGS.RenderedFaces.TWO,
            });
          }
          if (unmapped.length) {
            await model.highlight(unmapped, {
              color: new THREE.Color(MEP_SELECT_FALLBACK),
              opacity: 1,
              transparent: false,
              renderedFaces: FRAGS.RenderedFaces.TWO,
            });
          }
        } else {
          await model.highlight(ids, {
            color: new THREE.Color(DEFAULT_SELECT_COLOR),
            opacity: 1,
            transparent: false,
            renderedFaces: FRAGS.RenderedFaces.TWO,
          });
        }
      }
    }
    const conn = installConnectorCache.get(panelKey);
    if (!conn?.byModel) return;
    for (const [modelId, ids] of conn.byModel) {
      const model = models.get(modelId);
      if (!model || !ids.length) continue;
      await model.highlight(ids, {
        color: new THREE.Color(BIMSF_CONNECTOR_COLOR),
        opacity: 1,
        transparent: false,
        renderedFaces: FRAGS.RenderedFaces.TWO,
      });
    }
  };

  /** Play / Next: reveal only the newly added panel (no full re-hide / re-color). */
  const revealInstallStepFast = async (index: number) => {
    const key = installSequenceKeys[index];
    if (!key) return;
    await syncInstallDisciplineMaskForStep(index);
    await setBimsfPanelVisible(key, true);
    installAppliedVisibilityIndex = index;
    const conn = installConnectorCache.get(key);
    if (conn?.byModel) {
      for (const [modelId, ids] of conn.byModel) {
        await setModelIdsVisible(modelId, ids, true);
      }
    }
    await highlightInstallPanelFast(key);
    try {
      await fragments.update(true);
    } catch {
      /* ignore */
    }

    const discs = [...getDisciplinesForPanel(key)];
    let structureCount = 0;
    let mepCount = 0;
    let architectureCount = 0;
    let elementCount = 0;
    const byModel = bimsfIndex.get(key);
    if (byModel) {
      for (const [modelId, ids] of byModel) {
        const n = ids.length;
        elementCount += n;
        const d = modelDisciplineById.get(modelId);
        if (d === 'structure') structureCount += n;
        else if (d === 'mep') mepCount += n;
        else if (d === 'architecture') architectureCount += n;
      }
    }
    installCurrentDetails = fillInstallPresentationGaps({
      key,
      display: bimsfDisplayByKey.get(key) || key,
      container: bimsfDisplayByKey.get(key) || key,
      elementCount,
      structureCount,
      mepCount,
      architectureCount,
      disciplines: discs,
      sizeLabel: null,
      adjacentCount: 0,
      adjacentNames: [],
      pallet: null,
      material: null,
      weight: null,
      location: null,
      objectType: null,
      floor: isFoundationPanelKey(key) ? 0 : parseInstallSortKey(key).floor,
      connectors: {
        total: conn?.count || 0,
        byMark: conn?.byMark || {},
      },
    });
  };

  const goInstallSequence = async (
    direction: 'next' | 'prev' | 'goto',
    target?: number,
    opts?: { fast?: boolean }
  ) => {
    if (!installSequenceActive || !installSequenceKeys.length) {
      return { ok: false as const, error: 'Install sequence not active', ...getInstallSequenceState() };
    }
    if (installPlaying && !installPlayAdvancing) {
      installPlaying = false;
      installPlayToken += 1;
    }

    let nextIndex = installSequenceIndex;
    const panelCount = installSequenceKeys.length;
    const maxIndex = panelCount;
    if (direction === 'next') nextIndex = Math.min(installSequenceIndex + 1, maxIndex);
    else if (direction === 'prev') nextIndex = Math.max(installSequenceIndex - 1, 0);
    else if (direction === 'goto' && typeof target === 'number') {
      nextIndex = Math.max(0, Math.min(target, maxIndex));
    }

    if (nextIndex === installSequenceIndex && direction !== 'goto') {
      return { ok: true as const, ...getInstallSequenceState() };
    }

    const leavingFinale = installSequenceIndex >= panelCount && nextIndex < panelCount;
    const enteringFinale = nextIndex >= panelCount;
    installSequenceIndex = nextIndex;

    if (leavingFinale) {
      await hideCachedNonSequenceGeometry();
      await restoreInstallBuildFilters();
    }

    if (enteringFinale) {
      await applyInstallCompleteStage(!!opts?.fast);
    } else if (direction === 'next') {
      await revealInstallStepFast(nextIndex);
    } else if (direction === 'prev') {
      // Hide only panels after the new index — avoid full re-hide of 100+ panels
      await syncInstallDisciplineMaskForStep(nextIndex);
      await syncInstallVisibilityUpTo(nextIndex);
      await syncInstallConnectorsUpTo(nextIndex);
      try {
        await fragments.update(true);
      } catch {
        /* ignore */
      }
      const key = installSequenceKeys[nextIndex];
      if (key) {
        try {
          installCurrentDetails = await buildInstallPanelDetails(key);
        } catch {
          installCurrentDetails = null;
        }
      }
    } else {
      await applyInstallStep(nextIndex, { forceFullVisibility: true });
    }

    const state = getInstallSequenceState();
    try {
      window.dispatchEvent(new CustomEvent('uniqube-install-sequence', { detail: state }));
    } catch {
      /* ignore */
    }
    return { ok: true as const, ...state };
  };

  const exitInstallSequence = async () => {
    installPlaying = false;
    installPlayToken += 1;
    installPlayAdvancing = false;
    installSequenceActive = false;
    installSequenceIndex = 0;
    installAppliedVisibilityIndex = -1;
    installCurrentDetails = null;

    await setAllInstallPanelsVisible(true);
    await setAllConnectorsVisible(true);
    await restoreNonSequenceGeometry();
    installAllIdsByModel.clear();
    installAllConnectorIdsByModel.clear();
    installConnectorCache.clear();
    installProjectConnectorTotals = [];
    installLevelConnectorTotals = [];
    installSequenceKeys = [];
    installPersistentIdsByModel.clear();
    installSavedHideLayers = null;

    const tasks: Promise<any>[] = [];
    for (const [, m] of models.entries()) tasks.push(m.resetHighlight(undefined));
    await Promise.all(tasks);
    try {
      await reapplyRevitColors();
    } catch {
      /* optional */
    }
    lastFragmentHighlight = [];
    bimsfChecked.clear();
    bimsfNeighborFocusKey = null;
    await reapplyHiddenLayers();
    await fragments.update(true);

    const state = getInstallSequenceState();
    try {
      window.dispatchEvent(new CustomEvent('uniqube-install-sequence', { detail: state }));
    } catch {
      /* ignore */
    }
    return { ok: true as const, ...state };
  };

  const syncBimsfCheckboxUi = () => {
    document.querySelectorAll<HTMLElement>('.bimsf-panel-row[data-bimsf-key]').forEach((row) => {
      const key = row.dataset.bimsfKey || '';
      const checked = bimsfChecked.get(key) || new Set();
      row.classList.toggle('is-active', checked.size > 0);
      row.querySelectorAll<HTMLButtonElement>('.bimsf-msa-btn').forEach((btn) => {
        const disc = btn.dataset.disc as DisciplineKey | undefined;
        if (!disc) return;
        btn.classList.toggle('is-on', checked.has(disc));
        btn.setAttribute('aria-pressed', checked.has(disc) ? 'true' : 'false');
      });
    });
  };

  // Back-compat alias used after model load
  const renderBimsfPanelList = () => {
    // Project Browser Tree owns the BIMSF UI; keep selection API ready.
    try {
      (window as any).__uniqubeViewer = {
        ...((window as any).__uniqubeViewer || {}),
        toggleBimsfDiscipline,
        selectBimsfPanelAllDisciplines,
        applyBimsfCheckedSelection,
        highlightArchitecturalLayer,
        highlightBimsfNeighbors,
        toggleBimsfConnectors,
        isBimsfConnectorKey: (k: string) => isBimsfConnectorKey(String(k || '').toLowerCase()),
        getBimsfNeighborFocus: () => bimsfNeighborFocusKey,
        getBimsfConnectorFocus: () => [...bimsfConnectorFocusKeys],
        getBimsfChecked: () => {
          const out: Record<string, string[]> = {};
          for (const [k, set] of bimsfChecked) out[k] = [...set];
          return out;
        },
        getBimsfAvailableDisciplines: (panelKey: string) =>
          [...getDisciplinesForPanel(String(panelKey || '').toLowerCase())],
        getBimsfPanelKeys: () =>
          [...bimsfIndex.keys()].map((k) => ({
            key: k,
            display: bimsfDisplayByKey.get(k) || k,
            disciplines: [...getDisciplinesForPanel(k)],
            isConnector: isBimsfConnectorKey(k),
          })),
        enterInstallSequence,
        goInstallSequence,
        exitInstallSequence,
        getInstallSequenceState,
      };
    } catch {
      /* ignore */
    }
  };

  /** Re-apply stored Revit colours (call after clearing selection highlights). */
  const reapplyRevitColors = async () => {
    for (const [modelId, localColor] of revitColorByModel) {
      const model = models.get(modelId);
      if (!model || localColor.size === 0) continue;
      const byColor = new Map<string, number[]>();
      localColor.forEach((hex, localId) => {
        const list = byColor.get(hex) || [];
        list.push(localId);
        byColor.set(hex, list);
      });
      for (const [hex, ids] of byColor) {
        try {
          await model.highlight(ids, {
            color: new THREE.Color(hex),
            renderedFaces: 1,
            opacity: 1,
            transparent: false,
          });
        } catch {
          /* ignore */
        }
      }
    }
    // Structure BIMSF always uses stainless metallic in normal view
    try {
      await applyStructureBimsfMetallic();
    } catch (e) {
      console.warn('applyStructureBimsfMetallic:', e);
      fragments.update(true);
    }
  };

  /** Apply stainless metallic to all Structure BIMSF elements (normal view default). */
  const applyStructureBimsfMetallic = async () => {
    if (fragmentSelectionActive) return;
    if (!bimsfIndex.size) {
      await fragments.update(true);
      return;
    }
    for (const [, byModel] of bimsfIndex) {
      for (const [modelId, ids] of byModel) {
        if (modelDisciplineById.get(modelId) !== 'structure') continue;
        const model = models.get(modelId);
        if (!model || !ids.length) continue;
        const unique = [...new Set(ids)];
        const CHUNK = 400;
        for (let i = 0; i < unique.length; i += CHUNK) {
          await model.highlight(unique.slice(i, i + CHUNK), {
            color: new THREE.Color(STEEL_SELECT_COLOR),
            opacity: 1,
            transparent: false,
            renderedFaces: FRAGS.RenderedFaces.TWO,
            customId: BIMSF_STAINLESS_ID,
          } as any);
        }
      }
    }
    await fragments.update(true);
  };

  // Fetch project models from backend API
  const fetchProjectModels = async (projectId: string) => {
    try {
      console.log(`📡 Fetching models for project ${projectId} from backend...`);

      // Get authentication token
      const token = localStorage.getItem('auth_token');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json'
      };

      // [local] duplicate helper (unused)
      const __findPathToLocalId_LOCAL_1 = (spatialData: any, targetId: number): any[] | null => {
        const path: any[] = [];
        const visit = (node: any): boolean => {
          if (!node) return false;
          const nodeId = node.localId || node.expressID;
          path.push(node);
          if (nodeId === targetId) return true;
          if (node.children && Array.isArray(node.children)) {
            for (const child of node.children) {
              if (visit(child)) return true;
            }
          }
          path.pop();
          return false;
        };
        if (Array.isArray(spatialData)) {
          for (const root of spatialData) {
            if (visit(root)) return [...path];
          }
          return null;
        } else {
          return visit(spatialData) ? [...path] : null;
        }
      };

      // [local] duplicate helper (unused)
      const __resolvePanelByHierarchy_LOCAL_1 = async (model: FRAGS.FragmentsModel, localId: number): Promise<{ panelData: any, mappedLocalId: number } | null> => {
        try {
          const cacheKey = (model as any).modelId || (model as any).threads?.modelId || 'default';
          let spatialStructure = spatialStructureCache.get(cacheKey);
          if (!spatialStructure) {
            spatialStructure = await model.getSpatialStructure();
            spatialStructureCache.set(cacheKey, spatialStructure);
          }
          const path = findPathToLocalId(spatialStructure, localId);
          if (path && path.length) {
            // Try ancestors first (closest upwards)
            for (let i = path.length - 1; i >= 0; i--) {
              const pid = path[i].localId || path[i].expressID;
              if (pid !== null && pid !== undefined && localIdPanelMap.has(pid)) {
                return { panelData: localIdPanelMap.get(pid), mappedLocalId: pid };
              }
            }
            // Limited descendant scan
            const targetNode = path[path.length - 1];
            const q: any[] = [...(targetNode.children || [])];
            let visited = 0;
            while (q.length && visited < 1000) {
              const n = q.shift();
              visited++;
              const nid = n.localId || n.expressID;
              if (nid !== null && nid !== undefined && localIdPanelMap.has(nid)) {
                return { panelData: localIdPanelMap.get(nid), mappedLocalId: nid };
              }
              if (n.children && Array.isArray(n.children)) q.push(...n.children);
            }
          }
        } catch (e) {
          console.warn('resolvePanelByHierarchy failed', e);
        }
        return null;
      };

      // [local] duplicate helper (unused)
      const __buildLocationText_LOCAL_1 = (panelData: any, infoLocalId: number): string => {
        if (panelData) {
          const modelName = (panelData.modelName || 'Model').replace(/\.frag$/i, '');
          const storey = panelData.metadata?.storeyName || 'Storey';
          const name = panelData.name || panelData.tag || `Element ${infoLocalId}`;
          return `${modelName} > ${storey} > ${name}`;
        }
        return `Element ${infoLocalId}`;
      };

      // [local] duplicate helper (unused)
      const __findPathToLocalId_LOCAL_2 = (spatialData: any, targetId: number): any[] | null => {
        const path: any[] = [];
        const visit = (node: any): boolean => {
          if (!node) return false;
          const nodeId = node.localId || node.expressID;
          path.push(node);
          if (nodeId === targetId) return true;
          if (node.children && Array.isArray(node.children)) {
            for (const child of node.children) {
              if (visit(child)) return true;
            }
          }
          path.pop();
          return false;
        };
        if (Array.isArray(spatialData)) {
          for (const root of spatialData) {
            if (visit(root)) return [...path];
          }
          return null;
        } else {
          return visit(spatialData) ? [...path] : null;
        }
      };

      // [local] duplicate helper (unused)
      const __resolvePanelByHierarchy_LOCAL_2 = async (model: FRAGS.FragmentsModel, localId: number): Promise<{ panelData: any, mappedLocalId: number } | null> => {
        try {
          const cacheKey = (model as any).modelId || (model as any).threads?.modelId || 'default';
          let spatialStructure = spatialStructureCache.get(cacheKey);
          if (!spatialStructure) {
            spatialStructure = await model.getSpatialStructure();
            spatialStructureCache.set(cacheKey, spatialStructure);
          }
          const path = findPathToLocalId(spatialStructure, localId);
          if (path && path.length) {
            // 1) Try ancestors (closest first)
            for (let i = path.length - 1; i >= 0; i--) {
              const pid = path[i].localId || path[i].expressID;
              if (pid !== null && pid !== undefined && localIdPanelMap.has(pid)) {
                return { panelData: localIdPanelMap.get(pid), mappedLocalId: pid };
              }
            }
            // 2) Try limited search among descendants (up to 1000)
            const targetNode = path[path.length - 1];
            const q: any[] = [...(targetNode.children || [])];
            let visited = 0;
            while (q.length && visited < 1000) {
              const n = q.shift();
              visited++;
              const nid = n.localId || n.expressID;
              if (nid !== null && nid !== undefined && localIdPanelMap.has(nid)) {
                return { panelData: localIdPanelMap.get(nid), mappedLocalId: nid };
              }
              if (n.children && Array.isArray(n.children)) q.push(...n.children);
            }
          }
        } catch (e) {
          console.warn('resolvePanelByHierarchy failed', e);
        }
        return null;
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const response = await fetch(`${API_BASE_URL}/projects/${projectId}`, {
        headers
      });

      if (!response.ok) {
        if (response.status === 404) {
          throw new ProjectNotFoundError(`Project with ID ${projectId} not found. Please check the project ID or return to the dashboard.`);
        } else if (response.status === 403) {
          throw new ProjectNotFoundError(`Access denied to project ${projectId}. Log in as admin@uniqube.com or ask an admin to add you to this project.`);
        } else if (response.status >= 500) {
          throw new NetworkError(`Server error (${response.status}). The server may be experiencing issues. Please try again later.`);
        } else {
          throw new NetworkError(`Failed to fetch project: ${response.statusText}`);
        }
      }

      const projectData = await response.json();
      console.log('✅ Project data received:', projectData);

      // Extract models from project data — only ACTIVE versions for the 3D viewer.
      // modelHistory includes replaced versions (isActive=false); loading those shows the old model.
      const modelsList: Array<{ id: string; name: string; status: string; category: string; version?: number; isActive: boolean }> = [];
      const seen = new Set<string>();

      const pushIfActive = (model: { id?: string; originalFilename?: string; name?: string; status?: string; category?: string; version?: number; isActive?: boolean } | null | undefined) => {
        if (!model || !model.id || seen.has(model.id)) return;
        if (model.isActive === false) return;
        // If isActive is missing, keep READY models (older API payloads)
        if (model.isActive !== true && model.status && String(model.status).toUpperCase() !== 'READY') {
          return;
        }
        seen.add(model.id);
        modelsList.push({
          id: model.id,
          name: model.originalFilename || model.name || model.id,
          status: model.status || 'READY',
          category: model.category || 'OTHER',
          version: model.version,
          isActive: true,
        });
      };

      if (projectData.currentModel) {
        pushIfActive(projectData.currentModel);
      }

      if (projectData.modelHistory && projectData.modelHistory.length > 0) {
        for (const model of projectData.modelHistory) {
          pushIfActive(model);
        }
      }

      // Prefer one active model per category (highest version if duplicates slip through)
      const byCategory = new Map();
      for (const m of modelsList) {
        const key = m.category || 'OTHER';
        const prev = byCategory.get(key);
        if (!prev || (m.version || 0) > (prev.version || 0)) {
          byCategory.set(key, m);
        }
      }
      const activeModels = Array.from(byCategory.values());

      console.log(`📦 Found ${activeModels.length} active model(s) for project (filtered from history)`);
      return activeModels;

    } catch (error) {
      console.error('❌ Failed to fetch project models:', error);

      // Re-throw custom errors
      if (error instanceof ProjectNotFoundError || error instanceof NetworkError) {
        throw error;
      }

      // Handle network/fetch errors
      if (error instanceof TypeError && error.message.includes('fetch')) {
        throw new NetworkError('Cannot connect to server. Please check your internet connection');
      }

      // Unknown error
      throw new NetworkError(`Unexpected error while fetching project: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  };

  const resolveDiscipline = (
    category?: string | null,
    name?: string | null
  ): DisciplineKey | null => {
    const c = (category || '').toLowerCase();
    if (c === 'mep' || c === 'electrical') return 'mep';
    if (c === 'structure' || c === 'structural') return 'structure';
    if (c === 'architecture' || c === 'architectural' || c === 'arch') return 'architecture';
    const n = (name || '').toLowerCase();
    if (n.includes('mep')) return 'mep';
    if (n.includes('struct')) return 'structure';
    if (n.includes('arch')) return 'architecture';
    return null;
  };

  const registerModelDiscipline = (
    modelId: string,
    category?: string | null,
    name?: string | null
  ) => {
    const disc = resolveDiscipline(category, name);
    if (disc) modelDisciplineById.set(modelId, disc);
    else modelDisciplineById.delete(modelId);
  };

  const updateDisciplineButtonsUi = () => {
    // UI order is alphabetical: Architecture → MEP → Structure
    const map: Array<[DisciplineKey, string]> = [
      ['architecture', 'discipline-arch-btn'],
      ['mep', 'discipline-mep-btn'],
      ['structure', 'discipline-str-btn'],
    ];
    map.forEach(([disc, id]) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      const hasModel = [...modelDisciplineById.values()].some((d) => d === disc);
      btn.toggleAttribute('disabled', !hasModel);
      btn.classList.toggle('active', hasModel && disciplineVisible[disc]);
      btn.setAttribute(
        'aria-pressed',
        hasModel && disciplineVisible[disc] ? 'true' : 'false'
      );
    });
  };

  const setDisciplineVisible = async (disc: DisciplineKey, visible: boolean) => {
    disciplineVisible[disc] = visible;
    updateDisciplineButtonsUi();
    if (installSequenceActive) {
      await syncInstallDisciplineMaskForStep(installSequenceIndex);
      await applyInstallStep(installSequenceIndex, { forceFullVisibility: true });
      console.log(`${visible ? '👁️ Show' : '🙈 Hide'} ${disc} model(s) (install sequence)`);
      return;
    }
    for (const [id, d] of modelDisciplineById.entries()) {
      if (d !== disc) continue;
      const model = models.get(id);
      if (model?.object) model.object.visible = visible;
    }
    try {
      await fragments.update(true);
    } catch { /* ignore */ }
    console.log(`${visible ? '👁️ Show' : '🙈 Hide'} ${disc} model(s)`);
  };

  /** Skip models hidden via ARCH/MEP/STR (or object.visible=false) for picking */
  const isModelVisibleForPick = (
    modelKey: string,
    model: FRAGS.FragmentsModel
  ): boolean => {
    try {
      if (model?.object && model.object.visible === false) return false;
    } catch { /* ignore */ }
    const disc = modelDisciplineById.get(modelKey);
    if (disc && !disciplineVisible[disc]) return false;
    return true;
  };

  const withTimeout = async <T,>(promise: Promise<T>, ms: number, label: string): Promise<T | void> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        promise,
        new Promise<void>((resolve) => {
          timer = setTimeout(() => {
            console.warn(`⏱️ ${label} timed out after ${ms}ms — continuing`);
            resolve();
          }, ms);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  const emitProgress = (progress: number, status: string) => {
    window.dispatchEvent(new CustomEvent('viewer-progress', {
      detail: { progress, status }
    }));
  };

  const renderedModelBox = (model: FRAGS.FragmentsModel) => {
    model.object.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(model.object);
  };

  const localModelBox = (model: FRAGS.FragmentsModel, rendered: THREE.Box3) => {
    const local = rendered.clone();
    local.min.sub(model.object.position);
    local.max.sub(model.object.position);
    return local;
  };

  const boxesNearlyOverlap = (a: THREE.Box3, b: THREE.Box3) => {
    const sizeA = a.getSize(new THREE.Vector3()).length();
    const sizeB = b.getSize(new THREE.Vector3()).length();
    const pad = Math.max(sizeA, sizeB, 1) * 0.5;
    return a.clone().expandByScalar(pad).intersectsBox(b);
  };

  const coordinateElevation = async (model: FRAGS.FragmentsModel) => {
    try {
      const coords = await model.getCoordinates();
      const elevation = Number(coords?.[1]);
      return Number.isFinite(elevation) ? elevation : 0;
    } catch {
      return 0;
    }
  };

  /**
   * ThatOpen auto-coordinates later models from IFC survey bases. Some Revit
   * fragment exports already share a local plan, so that survey shift pulls
   * Architecture and Structure kilometres apart. Snap the plan back when the
   * unshifted frames still overlap, and keep the relative elevation from the
   * model coordinates. Leave models that auto-coordinate already brought
   * together, such as the bathroom pod, unchanged.
   */
  const alignFederatedModelFrames = async () => {
    const loaded = Array.from(models.values()).filter((model) => model?.object);
    if (loaded.length < 2) return;

    try {
      await fragments.update(true);
    } catch { /* ignore */ }

    const measured = loaded
      .map((model) => {
        const rendered = renderedModelBox(model);
        return {
          model,
          rendered,
          local: rendered.isEmpty() ? rendered : localModelBox(model, rendered),
        };
      })
      .filter((item) => !item.rendered.isEmpty());

    if (measured.length < 2) return;
    const base = measured[0];
    const baseElevation = await coordinateElevation(base.model);

    for (const item of measured.slice(1)) {
      const span = Math.max(
        base.rendered.getSize(new THREE.Vector3()).length(),
        item.rendered.getSize(new THREE.Vector3()).length(),
        1,
      );
      const renderedFar =
        base.rendered.getCenter(new THREE.Vector3()).distanceTo(
          item.rendered.getCenter(new THREE.Vector3()),
        ) > span * 1.5;
      if (!renderedFar) continue;
      if (!boxesNearlyOverlap(base.local, item.local)) continue;

      const itemElevation = await coordinateElevation(item.model);
      item.model.object.position.set(
        base.model.object.position.x,
        base.model.object.position.y + (baseElevation - itemElevation),
        base.model.object.position.z,
      );
      item.model.object.updateMatrixWorld(true);
      console.log(`Aligned ${item.model.modelId} with the base model frame`);
    }

    try {
      await fragments.update(true);
    } catch { /* ignore */ }
  };

  const computeRenderedModelsBox = () => {
    const combined = new THREE.Box3();
    models.forEach((model) => {
      if (!model?.object) return;
      const bbox = renderedModelBox(model);
      if (!bbox.isEmpty()) combined.union(bbox);
    });
    return combined;
  };

  const ensureViewerClipPlanes = (box: THREE.Box3) => {
    const size = box.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z, size.length(), 20);
    const cameraAny = world.camera as OBC.OrthoPerspectiveCamera & {
      threePersp?: THREE.PerspectiveCamera;
      threeOrtho?: THREE.OrthographicCamera;
    };
    for (const cam of [world.camera.three, cameraAny.threePersp, cameraAny.threeOrtho]) {
      if (!cam || typeof cam.updateProjectionMatrix !== 'function') continue;
      const nextFar = Math.max(cam.far || 1000, span * 20, 1000);
      if (cam.far !== nextFar) {
        cam.far = nextFar;
        cam.updateProjectionMatrix();
      }
    }
    const controls: any = world.camera.controls;
    // First-person locks maxDistance at 1. Leave that mode alone.
    if (controls && typeof controls.maxDistance === 'number' && controls.maxDistance > 1.5) {
      controls.maxDistance = Math.max(controls.maxDistance, span * 8, 300);
    }
  };

  const fitCameraToLoadedModels = async (distanceFactor = 1.8) => {
    await alignFederatedModelFrames();
    let combinedBbox = computeRenderedModelsBox();
    if (combinedBbox.isEmpty()) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      await alignFederatedModelFrames();
      combinedBbox = computeRenderedModelsBox();
    }
    if (combinedBbox.isEmpty()) return false;

    console.log('Combined bounding box min:', combinedBbox.min);
    console.log('Combined bounding box max:', combinedBbox.max);

    const center = combinedBbox.getCenter(new THREE.Vector3());
    const size = combinedBbox.getSize(new THREE.Vector3());
    console.log('Combined center:', center);
    console.log('Combined size:', size);

    const maxDim = Math.max(size.x, size.y, size.z, 1);
    const distance = maxDim * distanceFactor;
    ensureViewerClipPlanes(combinedBbox);
    world.camera.controls.setLookAt(
      center.x + distance * 0.7,
      center.y + distance * 0.5,
      center.z + distance * 0.7,
      center.x,
      center.y,
      center.z,
      true,
    );
    try {
      await fragments.update(true);
    } catch { /* ignore */ }
    return true;
  };

  const loadModels = async (explicitModels?: Array<{ id: string; name: string; category?: string }>) => {
    console.log("=== LOADING MODELS ===");
    emitProgress(10, 'Fetching model list...');
    bimsfBoundsCache.clear();
    bimsfNeighborFocusKey = null;
    await loadBimsfPanelDisciplineHints();

    // Fetch models from database (or use explicit revision selection)
    let projectModels = explicitModels && explicitModels.length
      ? explicitModels.map((m) => ({
          id: m.id,
          name: m.name,
          status: 'READY',
          category: m.category || 'OTHER',
        }))
      : await fetchProjectModels(projectIdFromUrl);

    // Check if models exist in database
    if (projectModels.length === 0) {
      console.warn('⚠️  No models found in database for this project');
      console.log('📝 Please upload models via the Project Dashboard');
      allModelsLoaded = true;
      emitProgress(100, 'Ready');

      // Show message in UI
      const treeContainer = document.getElementById("treeContainer");
      if (treeContainer) {
        treeContainer.innerHTML = `
        <div style="padding: 20px; text-align: center; color: #64748b;">
          <div style="font-size: 48px; margin-bottom: 16px;">📦</div>
          <div style="font-weight: 600; margin-bottom: 8px;">No Models Available</div>
          <div style="font-size: 14px;">Please upload models via the Project Dashboard</div>
        </div>
      `;
      }

      return;
    }

    // Calculate progress increments
    const progressPerModel = 70 / projectModels.length;
    let currentProgress = 10;

    // Load models from database
    for (let i = 0; i < projectModels.length; i++) {
      const modelInfo = projectModels[i];
      try {
        const cleanName = modelInfo.name.replace(/\.frag$/i, '');
        const progressStatus = projectModels.length > 1
          ? `Loading model ${i + 1}/${projectModels.length}: ${cleanName}`
          : `Loading model: ${cleanName}`;
        emitProgress(currentProgress, progressStatus);

        console.log(`📥 Loading model: ${modelInfo.name} (${modelInfo.id})`);

        const buffer = await fetchModelArrayBuffer(modelInfo.id);

        currentProgress += progressPerModel * 0.5;
        emitProgress(currentProgress, `Processing: ${cleanName}`);

        // Do not dual-load into OBC FragmentsManager here. Sharing the same
        // fragments worker + modelId hangs ThatOpen (stuck at ~45%).
        // 2D Views can load on demand later; 3D uses `fragments` below.
        const model = await withTimeout(
          fragments.load(buffer, { modelId: modelInfo.id }),
          120000,
          `fragments.load(${modelInfo.id})`
        );

        if (!model) {
          throw new Error(`fragments.load timed out for ${cleanName}`);
        }

        const loaded = model as FRAGS.FragmentsModel;
        models.set(modelInfo.id, loaded);
        registerModelDiscipline(modelInfo.id, modelInfo.category, modelInfo.name);
        applyLodVisibilityTuning(loaded, `${modelInfo.category || ''} ${modelInfo.name || ''}`);
        console.log(`✅ Loaded: ${modelInfo.name} (ID: ${modelInfo.id})`);

        // Restore Revit system / material colours (e.g. DCW blue #0000FF)
        try {
          await applyRevitColorMap(modelInfo.id, loaded);
        } catch (colorErr) {
          console.warn(`⚠️ Could not apply Revit colors for ${modelInfo.name}:`, colorErr);
        }
        try {
          await indexBimsfMapForModel(modelInfo.id, loaded);
        } catch (bimsfErr) {
          console.warn(`⚠️ Could not index BIMSF for ${modelInfo.name}:`, bimsfErr);
        }

        currentProgress += progressPerModel * 0.5;
        emitProgress(currentProgress, `Ready`);

      } catch (error) {
        console.warn(`❌ Could not load ${modelInfo.name}:`, error);
        currentProgress += progressPerModel;
        emitProgress(currentProgress, `Ready`);
      }
    }

    allModelsLoaded = true;
    console.log(`=== ALL MODELS LOADED: ${models.size} ===`);
    updateDisciplineButtonsUi();
    // Ensure structure concrete floor slabs stay visible (they live on Structure, not Architecture)
    try {
      for (const [modelId, model] of models.entries()) {
        if (modelDisciplineById.get(modelId) !== 'structure') continue;
        const floorIds = await collectFloorSlabGeometryIds(model);
        if (floorIds.size) {
          await setModelIdsVisible(modelId, [...floorIds], true);
        }
      }
      await withTimeout(fragments.update(true), 15000, 'fragments.update after load');
    } catch (e) {
      console.warn('ensure floor slab visibility:', e);
    }
    try {
      renderBimsfPanelList();
    } catch (e) {
      console.warn('renderBimsfPanelList:', e);
    }
    try {
      await withTimeout(applyStructureBimsfMetallic(), 20000, 'applyStructureBimsfMetallic after load');
      console.log('✨ Structure BIMSF stainless applied (normal view)');
    } catch (e) {
      console.warn('applyStructureBimsfMetallic after load:', e);
    }
    emitProgress(80, 'Setting up camera...');

    // Auto-fit camera after models are in one frame and their tiles exist.
    setTimeout(() => {
      void fitCameraToLoadedModels(1.8);
    }, 200);
  };

  try {
    await loadModels();
  } catch (error) {
    console.error('❌ Failed to load models:', error);
    throw error; // Re-throw to trigger ViewerPage error state
  }

  const emitSwitchProgress = (progress: number, status: string) => {
    window.dispatchEvent(new CustomEvent('viewer-loading', {
      detail: { isLoading: true, progress, status, title: 'Switching Version', subtitle: status }
    }));
    emitProgress(progress, status);
  };

  const disposeLoadedModels = async () => {
    const ids = Array.from(models.keys());
    for (const id of ids) {
      try {
        const model = models.get(id);
        try {
          const obj = (model as any)?.object;
          if (obj?.parent) obj.parent.remove(obj);
        } catch { /* ignore */ }
        // disposeModel can hang in ThatOpen — never block the UI forever
        await withTimeout(fragments.disposeModel(id), 4000, `disposeModel(${id})`);
      } catch (e) {
        console.warn('disposeModel failed for', id, e);
      }
      try {
        if ((obcFragments as any).core?.disposeModel) {
          await withTimeout(
            Promise.resolve((obcFragments as any).core.disposeModel(id)),
            2000,
            `obc.disposeModel(${id})`
          );
        } else if ((obcFragments as any).list?.has?.(id)) {
          (obcFragments as any).list.delete(id);
        }
      } catch { /* ignore */ }
      models.delete(id);
    }
    modelDisciplineById.clear();
    disciplineVisible.mep = true;
    disciplineVisible.structure = true;
    disciplineVisible.architecture = true;
    updateDisciplineButtonsUi();
    hideLayerState = {
      sheathing: false,
      walls: false,
      floors: false,
      acp: false,
      doorsWindows: false,
    };
    hideLayerIds.sheathing = null;
    hideLayerIds.walls = null;
    hideLayerIds.floors = null;
    hideLayerIds.acp = null;
    hideLayerIds.doorsWindows = null;
    document.getElementById('hide-layers-btn')?.classList.remove('active');
    const hideSheathCb = document.getElementById('hide-layer-sheathing') as HTMLInputElement | null;
    const hideWallsCb = document.getElementById('hide-layer-walls') as HTMLInputElement | null;
    const hideFloorsCb = document.getElementById('hide-layer-floors') as HTMLInputElement | null;
    const hideAcpCb = document.getElementById('hide-layer-acp') as HTMLInputElement | null;
    const hideDwCb = document.getElementById('hide-layer-doors-windows') as HTMLInputElement | null;
    if (hideSheathCb) hideSheathCb.checked = true;
    if (hideWallsCb) hideWallsCb.checked = true;
    if (hideFloorsCb) hideFloorsCb.checked = true;
    if (hideAcpCb) hideAcpCb.checked = true;
    if (hideDwCb) hideDwCb.checked = true;
    try {
      window.dispatchEvent(new CustomEvent('uniqube-hide-layers-reset'));
    } catch { /* ignore */ }
    try {
      await withTimeout(fragments.update(true), 2000, 'fragments.update');
    } catch { /* ignore */ }
    allModelsLoaded = false;
  };

  const loadRevisionModels = async (
    revisionModels: Array<{ id: string; name: string; category?: string }>
  ) => {
    emitSwitchProgress(5, 'Clearing current model...');
    try {
      await disposeLoadedModels();
      emitSwitchProgress(15, 'Loading selected version...');

      const stamped = revisionModels.map((m, idx) => ({
        ...m,
        fragmentKey: `${m.id}__rev_${Date.now()}_${idx}`,
      }));

      console.log('=== LOADING REVISION MODELS ===', stamped.map((s) => s.id));

      if (stamped.length === 0) {
        allModelsLoaded = true;
        window.dispatchEvent(new CustomEvent('viewer-loading', {
          detail: { isLoading: false, progress: 100, status: 'No models in this version' }
        }));
        return;
      }

      const progressPerModel = 70 / stamped.length;
      let currentProgress = 15;

      for (let i = 0; i < stamped.length; i++) {
        const modelInfo = stamped[i];
        try {
          emitSwitchProgress(
            currentProgress,
            `Downloading ${i + 1}/${stamped.length}: ${modelInfo.name.replace(/\.frag$/i, '')}`
          );

          const buffer = await fetchModelArrayBuffer(modelInfo.id);

          emitSwitchProgress(currentProgress + progressPerModel * 0.4, `Processing model ${i + 1}...`);

          const fragId = modelInfo.fragmentKey;
          // Skip OBC dual-load on revision switch — it often hangs and isn't needed for 3D view
          const model = await withTimeout(
            fragments.load(buffer, { modelId: fragId }),
            120000,
            `fragments.load(${fragId})`
          );
          if (model) {
            models.set(fragId, model as FRAGS.FragmentsModel);
            registerModelDiscipline(fragId, modelInfo.category, modelInfo.name);
            applyLodVisibilityTuning(model as FRAGS.FragmentsModel, `${modelInfo.category || ''} ${modelInfo.name || ''}`);
            console.log(`✅ Revision loaded: ${modelInfo.name} as ${fragId}`);
            try {
              await applyRevitColorMap(modelInfo.id, model as FRAGS.FragmentsModel);
            } catch (colorErr) {
              console.warn(`⚠️ Could not apply Revit colors for ${modelInfo.name}:`, colorErr);
            }
            try {
              await indexBimsfMapForModel(fragId, model as FRAGS.FragmentsModel, modelInfo.id);
            } catch (bimsfErr) {
              console.warn(`⚠️ Could not index BIMSF for ${modelInfo.name}:`, bimsfErr);
            }
          } else {
            throw new Error('fragments.load timed out or returned empty');
          }
          currentProgress += progressPerModel;
          emitSwitchProgress(Math.min(currentProgress, 90), `Loaded ${i + 1}/${stamped.length}`);
        } catch (error) {
          console.warn(`❌ Could not load revision model ${modelInfo.name}:`, error);
          currentProgress += progressPerModel;
          emitSwitchProgress(Math.min(currentProgress, 90), `Skipped failed model ${i + 1}`);
        }
      }

      allModelsLoaded = true;
      updateDisciplineButtonsUi();
      try {
        renderBimsfPanelList();
      } catch (e) {
        console.warn('renderBimsfPanelList after revision load:', e);
      }
      try {
        await applyStructureBimsfMetallic();
      } catch (e) {
        console.warn('applyStructureBimsfMetallic after revision load:', e);
      }
      try {
        await withTimeout(fragments.update(true), 3000, 'fragments.update after load');
      } catch { /* ignore */ }

      setTimeout(() => {
        void fitCameraToLoadedModels(1.8);
      }, 200);

      window.dispatchEvent(new CustomEvent('viewer-loading', {
        detail: { isLoading: false, progress: 100, status: 'Ready', title: 'Loading Viewer' }
      }));
      window.dispatchEvent(new CustomEvent('viewer-revision-loaded', {
        detail: { modelIds: revisionModels.map((m) => m.id) }
      }));
    } catch (e) {
      console.error('Failed to load revision:', e);
      window.dispatchEvent(new CustomEvent('viewer-loading', {
        detail: { isLoading: false, progress: 100, status: 'Failed to load version' }
      }));
      throw e;
    }
  };

  (window as any).__uniqubeViewer = {
    ...(window as any).__uniqubeViewer,
    projectId: projectIdFromUrl,
    loadRevisionModels,
    getLoadedModelIds: () => Array.from(models.keys()),
  };

  // Warm up 2D storey views in the background (non-blocking)
  try {
    if (views2d) {
      // Don't await to keep initialization snappy
      views2d.createStoreyViews().catch((e: any) => {
        console.warn('⚠️ 2D storey warmup failed:', e);
      });
    }
  } catch { }

  /* MD
    ### 🌳 Object Tree Implementation
    Now let's create an interactive object tree viewer similar to IFC viewers.
  */

  interface TreeNodeData {
    localId: number;
    name: string;
    category: string;
    children: TreeNodeData[];
    expressID?: number;
    modelName?: string;
    model?: FRAGS.FragmentsModel;
  }

  // Global cache for panel data (keyed by panel ID)
  const panelDataCache = new Map<string, any>();
  try {
    (globalThis as any).__uqPanelDataCache = panelDataCache;
  } catch {
    /* ignore */
  }
  // Map localId -> panel data (for quick lookup from selection)
  const localIdPanelMap = new Map<number, any>();

  // Auto-focus on element from URL (fetch from database)
  const elementIdFromUrl = urlParams.get('element');
  if (elementIdFromUrl) {
    console.log(`🎯 Auto-focusing on element from URL: ${elementIdFromUrl}`);

    // Fetch panel directly from database API
    setTimeout(async () => {
      try {
        const token = localStorage.getItem('auth_token');
        const headers: Record<string, string> = {
          'Content-Type': 'application/json'
        };
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        const response = await fetch(`${API_BASE_URL}/panels/${projectIdFromUrl}/${elementIdFromUrl}`, {
          headers
        });

        if (!response.ok) {
          const errorText = await response.text();
          console.warn(`⚠️ Failed to fetch panel ${elementIdFromUrl}: ${response.status}`);
          console.warn('Error response:', errorText);
          console.warn('Requested URL:', `${API_BASE_URL}/panels/${projectIdFromUrl}/${elementIdFromUrl}`);
          return;
        }

        const panel = await response.json();

        if (panel && panel.metadata?.ifcElementId) {
          const foundLocalId = parseInt(panel.metadata.ifcElementId);
          console.log(`✅ Found localId ${foundLocalId} for database element ${elementIdFromUrl}`);
          console.log(`📦 Panel belongs to model: ${panel.modelId}`);

          // Check if the panel's model is loaded
          const panelModel = models.get(panel.modelId);
          if (!panelModel) {
            console.error(`❌ Panel's model ${panel.modelId} is not loaded. Loaded models:`, Array.from(models.keys()));
            console.error(`💡 The URL specifies model=${modelIdFromUrl} but panel belongs to model=${panel.modelId}`);
            return;
          }

          selectElementByLocalId(foundLocalId, panel.modelId);
        } else {
          console.warn(`⚠️ Panel ${elementIdFromUrl} missing metadata.ifcElementId`);
          console.log('Panel data:', panel);
        }
      } catch (error) {
        console.error('❌ Error fetching panel for auto-focus:', error);
      }
    }, 1500); // Wait for viewer to be fully initialized
  }

  // Cache for spatial structures to avoid re-parsing
  const spatialStructureCache = new Map<string, any>();

  // Hoisted helpers (function declarations avoid TDZ issues)
  function findPathToLocalId(spatialData: any, targetId: number): any[] | null {
    const path: any[] = [];
    const visit = (node: any): boolean => {
      if (!node) return false;
      const nodeId = node.localId || node.expressID;
      path.push(node);
      if (nodeId === targetId) return true;
      if (node.children && Array.isArray(node.children)) {
        for (const child of node.children) {
          if (visit(child)) return true;
        }
      }
      path.pop();
      return false;
    };
    if (Array.isArray(spatialData)) {
      for (const root of spatialData) {
        if (visit(root)) return [...path];
      }
      return null;
    } else {
      return visit(spatialData) ? [...path] : null;
    }
  }

  async function resolvePanelByHierarchy(model: FRAGS.FragmentsModel, localId: number): Promise<{ panelData: any, mappedLocalId: number } | null> {
    try {
      const cacheKey = (model as any).modelId || (model as any).threads?.modelId || 'default';
      let spatialStructure = spatialStructureCache.get(cacheKey);
      if (!spatialStructure) {
        spatialStructure = await model.getSpatialStructure();
        spatialStructureCache.set(cacheKey, spatialStructure);
      }
      const path = findPathToLocalId(spatialStructure, localId);
      if (path && path.length) {
        // Try ancestors first (closest upwards)
        for (let i = path.length - 1; i >= 0; i--) {
          const pid = path[i].localId || path[i].expressID;
          if (pid !== null && pid !== undefined && localIdPanelMap.has(pid)) {
            return { panelData: localIdPanelMap.get(pid), mappedLocalId: pid };
          }
        }
        // Limited descendant scan
        const targetNode = path[path.length - 1];
        const q: any[] = [...(targetNode.children || [])];
        let visited = 0;
        while (q.length && visited < 1000) {
          const n = q.shift();
          visited++;
          const nid = n.localId || n.expressID;
          if (nid !== null && nid !== undefined && localIdPanelMap.has(nid)) {
            return { panelData: localIdPanelMap.get(nid), mappedLocalId: nid };
          }
          if (n.children && Array.isArray(n.children)) q.push(...n.children);
        }
      }
    } catch (e) {
      console.warn('resolvePanelByHierarchy failed', e);
    }
    return null;
  }

  function buildLocationText(panelData: any, infoLocalId: number): string {
    if (panelData) {
      const modelName = (panelData.modelName || 'Model').replace(/\.frag$/i, '');
      const storey = panelData.metadata?.storeyName || 'Storey';
      const name = panelData.name || panelData.tag || `Element ${infoLocalId}`;
      return `${modelName} > ${storey} > ${name}`;
    }
    return `Element ${infoLocalId}`;
  }
  // Helper: find model that contains a given localId
  const findModelForLocalId = async (localId: number): Promise<FRAGS.FragmentsModel | null> => {
    console.log(`🔍 Searching for localId ${localId} in ${models.size} loaded models`);
    for (const [modelId, m] of models.entries()) {
      try {
        console.log(`  Checking model: ${modelId}`);
        const boxes = await m.getBoxes([localId]);
        if (boxes && boxes.length > 0 && !boxes[0].isEmpty()) {
          console.log(`  ✅ Found localId ${localId} in model ${modelId}`);
          return m;
        }
        console.log(`  ❌ LocalId ${localId} not in model ${modelId}`);
      } catch (e) {
        console.log(`  ❌ Error checking model ${modelId}:`, e);
      }
    }
    console.warn(`⚠️ LocalId ${localId} not found in any of the ${models.size} loaded models`);
    return null;
  };

  // List of IFC types that are considered "Panels" and tracked in the database
  const PANEL_TYPES = [
    // Structural
    'IFCWALL', 'IFCWALLSTANDARDCASE', 'IFCSLAB', 'IFCBEAM', 'IFCCOLUMN',
    'IFCMEMBER', 'IFCPLATE', 'IFCCURTAINWALL', 'IFCFOOTING', 'IFCPILE',

    // Doors and Windows
    'IFCDOOR', 'IFCWINDOW', 'IFCDOORSTANDARDCASE', 'IFCWINDOWSTANDARDCASE',

    // Building Elements & Assemblies
    'IFCROOF', 'IFCSTAIR', 'IFCRAILING', 'IFCRAMP', 'IFCSPACE',
    'IFCFURNISHINGELEMENT', 'IFCELEMENTASSEMBLY', 'IFCBUILDINGELEMENTPART',
    'IFCELEMENTCOMPONENT', 'IFCDISCRETEACCESSORY', 'IFCMECHANICALFASTENER',

    // Reinforcement & Structural Components
    'IFCREINFORCINGBAR', 'IFCREINFORCINGMESH', 'IFCTENDON', 'IFCTENDONANCHOR',

    // MEP - Distribution
    'IFCDUCTFITTING', 'IFCDUCTSEGMENT', 'IFCPIPEFITTING', 'IFCPIPESEGMENT',
    'IFCFLOWSEGMENT',

    // MEP - Control & Terminals
    'IFCFLOWCONTROLLER', 'IFCFLOWTERMINAL', 'IFCVALVE', 'IFCDAMPER',
    'IFCAIRTERMINAL',

    // MEP - Electrical
    'IFCCABLECARRIERFITTING', 'IFCCABLECARRIERSEGMENT', 'IFCCABLESEGMENT',
    'IFCELECTRICALELEMENT', 'IFCELECTRICDISTRIBUTIONBOARD', 'IFCLIGHTFIXTURE',

    // MEP - HVAC Equipment
    'IFCFAN', 'IFCPUMP', 'IFCBOILER', 'IFCCHILLER', 'IFCCOIL', 'IFCHEATEXCHANGER'
  ];

  /** Pieces of a panel — never treat these as the selected panel. */
  const MEMBER_LIKE_TYPES = [
    'IFCMEMBER', 'IFCBEAM', 'IFCCOLUMN', 'IFCPLATE',
    'IFCBUILDINGELEMENTPART', 'IFCELEMENTCOMPONENT', 'IFCDISCRETEACCESSORY',
    'IFCMECHANICALFASTENER', 'IFCREINFORCINGBAR', 'IFCREINFORCINGMESH',
    'IFCTENDON', 'IFCTENDONANCHOR',
  ];

  const typeIsMemberLike = (typeRaw: string): boolean => {
    const typeNormalized = String(typeRaw || '').toUpperCase().replace(/^IFC/, '');
    return MEMBER_LIKE_TYPES.some((t) => typeNormalized.includes(t.replace(/^IFC/, '')));
  };

  // Helper: Find the ID of the nearest ancestor that is a "Panel" type
  // This uses the IFC spatial structure which is always fully loaded
  async function findParentPanelId(model: FRAGS.FragmentsModel, localId: number): Promise<number | null> {
    try {
      const cacheKey = (model as any).modelId || (model as any).threads?.modelId || 'default';
      let spatialStructure = spatialStructureCache.get(cacheKey);
      if (!spatialStructure) {
        spatialStructure = await model.getSpatialStructure();
        spatialStructureCache.set(cacheKey, spatialStructure);
      }

      const path = findPathToLocalId(spatialStructure, localId);
      if (path && path.length) {
        // Debug log to see values
        console.log(`🔍 Hierarchy path for ${localId}:`, path.map(n => `${n.type || n.category} (${n.localId || n.expressID})`));

        const nodeName = (n: any) => String(n?.name ?? n?.Name ?? '');

        // Prefer Structural Framing Assembly over Connections Assembly when both appear in the path
        const assemblyCandidates: { id: number; typeRaw: string; name: string }[] = [];
        for (let i = path.length - 1; i >= 0; i--) {
          const node = path[i];
          const parent = i > 0 ? path[i - 1] : null;
          let typeRaw = node.type || node.category;
          if (!typeRaw && parent) typeRaw = parent.type || parent.category;
          typeRaw = typeRaw || 'Unknown';
          const id = node.localId || node.expressID;
          const typeUpper = typeRaw.toUpperCase();
          const typeNormalized = typeUpper.replace(/^IFC/, '');
          const isPanel = PANEL_TYPES.some(t => {
            const tNormalized = t.replace(/^IFC/, '');
            return typeNormalized.includes(tNormalized);
          });
          if (isPanel && id !== null && id !== undefined && typeNormalized.includes('ELEMENTASSEMBLY')) {
            assemblyCandidates.push({ id, typeRaw, name: nodeName(node) });
          }
        }
        if (assemblyCandidates.length) {
          const framing = assemblyCandidates.find((c) => /framing/i.test(c.name));
          if (framing) {
            console.log(`✅ Parent assembly (Framing preferred): ${framing.typeRaw} (${framing.id})`);
            return framing.id;
          }
          const notConnection = assemblyCandidates.find(
            (c) => !/connection/i.test(c.name) && !/connections/i.test(c.name)
          );
          if (notConnection) {
            console.log(`✅ Parent assembly (non-connection): ${notConnection.typeRaw} (${notConnection.id})`);
            return notConnection.id;
          }
          const fallback = assemblyCandidates[assemblyCandidates.length - 1];
          console.log(`✅ Parent assembly (fallback): ${fallback.typeRaw} (${fallback.id})`);
          return fallback.id;
        }

        // Find ALL panel types in the path, then return the TOPMOST one
        let topmostPanelId: number | null = null;
        let topmostPanelType: string | null = null;

        // Walk up the path to find all "Panel" types
        for (let i = path.length - 1; i >= 0; i--) {
          const node = path[i];
          const parent = i > 0 ? path[i - 1] : null;

          // Use type OR category (fallback)
          let typeRaw = node.type || node.category;
          if (!typeRaw && parent) {
            typeRaw = parent.type || parent.category;
          }
          typeRaw = typeRaw || 'Unknown';

          const id = node.localId || node.expressID;

          // Robust check: Normalize both to remove "IFC" prefix
          const typeUpper = typeRaw.toUpperCase();
          const typeNormalized = typeUpper.replace(/^IFC/, '');

          // Check against our list (also normalized)
          const isPanel = PANEL_TYPES.some(t => {
            const tNormalized = t.replace(/^IFC/, '');
            return typeNormalized.includes(tNormalized);
          });
          if (isPanel && id !== null && id !== undefined && !typeIsMemberLike(typeRaw)) {
            // Keep updating to find the topmost container panel (assembly / wall / slab)
            topmostPanelId = id;
            topmostPanelType = typeRaw;
          }
        }

        if (topmostPanelId !== null) {
          console.log(`✅ Found topmost parent panel: ${topmostPanelType} (${topmostPanelId})`);
          return topmostPanelId;
        }

        console.log(`❌ No parent panel found in path for ${localId}`);
      }
    } catch (e) {
      console.warn('findParentPanelId failed', e);
    }
    return null;
  }

  // Helper: select element by localId (highlight + camera + info panel)
  const selectElementByLocalId = async (
    localId: number,
    modelId?: string,
    options?: { mode?: 'replace' | 'toggle' }
  ) => {
    try {
      await selectPanels(localId, modelId, { mode: options?.mode ?? 'replace' });
    } catch (e) {
      console.error('Error selecting element by localId:', e);
    }
  };

  // Build tree structure from spatial data (FULL TREE - no lazy loading)
  // Helper function to collect parent + all child IDs from spatial structure
  const collectParentAndChildIds = (spatialData: any, targetId: number): number[] => {
    const collected: number[] = [];

    const traverse = (node: any, foundTarget: boolean = false): boolean => {
      if (!node) return false;

      const nodeId = node.localId || node.expressID;

      // Check if this is the target node
      if (nodeId === targetId) {
        // Found the target! Collect this ID
        collected.push(nodeId);
        // console.log(`🎯 collectParentAndChildIds: Found target ${targetId}`);

        // Collect ALL children recursively
        if (node.children && Array.isArray(node.children)) {
          const collectAllChildren = (childNode: any) => {
            const childId = childNode.localId || childNode.expressID;
            if (childId !== null && childId !== undefined) {
              collected.push(childId);
            }
            if (childNode.children && Array.isArray(childNode.children)) {
              childNode.children.forEach(collectAllChildren);
            }
          };
          node.children.forEach(collectAllChildren);
        }

        // console.log(`📦 collectParentAndChildIds: Collected ${collected.length} IDs for target ${targetId}`);
        return true;
      }

      // Continue searching in children
      if (node.children && Array.isArray(node.children)) {
        for (const child of node.children) {
          if (traverse(child, foundTarget)) {
            return true;
          }
        }
      }

      return false;
    };

    // Handle both array and single object spatial data
    if (Array.isArray(spatialData)) {
      for (const root of spatialData) {
        if (traverse(root)) break;
      }
    } else {
      traverse(spatialData);
    }

    if (collected.length === 0) {
      // console.warn(`⚠️ collectParentAndChildIds: Target ${targetId} NOT FOUND in spatial structure`);
    }

    return collected;
  };

  const findSelectedPanelIndex = (modelId: string, panelLocalId: number, bimsfKey?: string) => {
    if (bimsfKey) {
      return selectedPanels.findIndex((p) => p.bimsfKey === bimsfKey);
    }
    return selectedPanels.findIndex((p) => p.modelId === modelId && p.panelLocalId === panelLocalId);
  };

  const uniquePanelCount = () => {
    const keys = new Set<string>();
    for (const p of selectedPanels) {
      keys.add(p.bimsfKey || `${p.modelId}:${p.panelLocalId}`);
    }
    return keys.size;
  };

  const selectionInfoEntry = (): PanelSelectionEntry | null => {
    if (!selectedPanels.length) return null;
    const keys = [...new Set(selectedPanels.map((p) => p.bimsfKey).filter(Boolean))];
    if (selectedPanels.length === 1) return selectedPanels[0];
    if (keys.length === 1 && selectedPanels.every((p) => p.bimsfKey === keys[0])) {
      return selectedPanels[0];
    }
    return null;
  };

  const authHeaders = (): Record<string, string> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const token = localStorage.getItem('auth_token');
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
  };

  const fetchPanelByExpressId = async (expressId: number): Promise<any | null> => {
    const cached = localIdPanelMap.get(expressId);
    if (cached?.id) return cached;
    if (!projectIdFromUrl) return cached || null;
    try {
      const response = await fetch(
        `${API_BASE_URL}/panels/${projectIdFromUrl}/by-express-id/${expressId}`,
        { method: 'GET', headers: authHeaders() }
      );
      if (!response.ok) return cached || null;
      const panel = await response.json();
      panel.localId = expressId;
      panel.type = panel.element?.ifcType || panel.objectType || panel.type;
      localIdPanelMap.set(expressId, panel);
      if (panel.id) panelDataCache.set(panel.id, panel);
      return panel;
    } catch (e) {
      console.warn('fetchPanelByExpressId failed', expressId, e);
      return cached || null;
    }
  };

  const resolvePanelHighlightIds = async (
    localId: number,
    modelId?: string
  ): Promise<{
    model: FRAGS.FragmentsModel;
    modelId: string;
    panelLocalId: number;
    fragmentIds: number[];
    bimsfKey?: string;
  } | null> => {
    let model: FRAGS.FragmentsModel | null = null;

    if (modelId) {
      model = models.get(modelId) || null;
      if (!model) {
        console.warn(`Specified model ${modelId} not found in loaded models`);
        model = await findModelForLocalId(localId);
      }
    } else {
      model = await findModelForLocalId(localId);
    }

    if (!model) {
      console.warn('No model found for localId', localId);
      return null;
    }

    const resolvedMapId = modelId || getModelMapId(model);
    if (!resolvedMapId) return null;

    const bimsfKey = findBimsfPanelKey(resolvedMapId, localId);
    if (bimsfKey) {
      const panelLocalId = canonicalLocalIdForBimsf(resolvedMapId, bimsfKey, localId);
      const ids = bimsfIndex.get(bimsfKey)?.get(resolvedMapId) || [panelLocalId];
      console.log(`ℹ️ Selection: BIMSF panel ${bimsfKey} (${ids.length} members)`);
      return {
        model,
        modelId: resolvedMapId,
        panelLocalId,
        fragmentIds: [...new Set(ids)],
        bimsfKey,
      };
    }

    let panelLocalId = localId;
    const parentId = await findParentPanelId(model, localId);
    if (parentId) {
      panelLocalId = parentId;
      console.log(`ℹ️ Selection: Resolved child ${localId} to parent ${panelLocalId}`);
    }

    let fragmentIds: number[] = [panelLocalId];
    try {
      const cacheKey = (model as any).modelId || (model as any).threads?.modelId || 'default';
      let spatialStructure = spatialStructureCache.get(cacheKey);
      if (!spatialStructure) {
        spatialStructure = await model.getSpatialStructure();
        spatialStructureCache.set(cacheKey, spatialStructure);
      }
      if (spatialStructure) {
        const related = collectParentAndChildIds(spatialStructure, panelLocalId);
        if (related.length > 0) {
          fragmentIds = related;
        }
      }
    } catch (e) {
      console.warn('Could not compute parent/children for localId', panelLocalId, e);
    }

    return { model, modelId: resolvedMapId, panelLocalId, fragmentIds };
  };

  const buildHighlightSnapshotFromSelection = () => {
    const byModel = new Map<string, Set<number>>();
    for (const entry of selectedPanels) {
      if (!byModel.has(entry.modelId)) byModel.set(entry.modelId, new Set());
      entry.fragmentIds.forEach((id) => byModel.get(entry.modelId)!.add(id));
    }
    return Array.from(byModel.entries()).map(([mid, ids]) => ({
      modelId: mid,
      ids: [...ids],
    }));
  };

  const applySelectionHighlight = async () => {
    const snapshot = buildHighlightSnapshotFromSelection();
    saveFragmentHighlightSnapshot(snapshot);
    await applyGhostAndHighlights(snapshot);
  };

  const updateSelectionStatusBar = () => {
    const summary = document.getElementById('selection-summary');
    const countText = document.getElementById('selection-count-text');
    if (!summary || !countText) return;
    if (uniquePanelCount() <= 1) {
      summary.classList.add('panel-hidden');
      return;
    }
    summary.classList.remove('panel-hidden');
    countText.textContent = `${uniquePanelCount()} panels selected`;
  };

  const showSelectionInfoPanel = async () => {
    const infoPanel = document.getElementById('infoPanel');
    const statusPanel = document.getElementById('statusPanel');
    const groupsPanel = document.getElementById('groupsPanel');

    if (!selectedPanels.length) {
      infoPanel?.classList.add('panel-hidden');
      return;
    }

    const entry = selectionInfoEntry();
    if (entry) {
      let panelData = localIdPanelMap.get(entry.panelLocalId);
      if (!panelData?.id) {
        panelData = await fetchPanelByExpressId(entry.panelLocalId);
      }
      if (!panelData?.id && entry.bimsfKey) {
        const ids = bimsfIndex.get(entry.bimsfKey)?.get(entry.modelId) || [];
        for (const id of ids) {
          panelData = await fetchPanelByExpressId(id);
          if (panelData?.id) break;
        }
      }
      if (panelData && entry.bimsfKey) {
        const byModel = bimsfIndex.get(entry.bimsfKey);
        if (byModel) {
          for (const ids of byModel.values()) {
            for (const id of ids) {
              if (!localIdPanelMap.get(id)?.id) localIdPanelMap.set(id, panelData);
            }
          }
        }
      }
      const displayName =
        (entry.bimsfKey && bimsfDisplayByKey.get(entry.bimsfKey)) ||
        panelData?.name ||
        panelData?.tag ||
        entry.name ||
        'Panel';
      updateInfoPanel({
        localId: entry.panelLocalId,
        name: displayName,
        type: entry.bimsfKey ? 'BIMSF Panel' : (panelData?.type || 'Panel'),
        tag: panelData?.tag || displayName,
        id: panelData?.id,
        elementId: panelData?.elementId,
        metadata: panelData?.metadata,
        category: 'element',
        children: [],
        panelData: panelData || {
          name: displayName,
          tag: displayName,
          metadata: { BIMSF_Container: entry.bimsfKey },
        },
      } as any);
      return;
    }

    if (statusPanel) statusPanel.classList.add('panel-hidden');
    if (groupsPanel) groupsPanel.classList.add('panel-hidden');
    if (infoPanel) {
      infoPanel.classList.remove('panel-hidden');
      void renderMultiSelectionInfoPanel();
    }
  };

  const clearPanelSelection = async () => {
    selectedPanels = [];
    lastFragmentHighlight = [];
    fragmentSelectionActive = false;
    for (const [, m] of models.entries()) {
      await m.resetHighlight(undefined);
    }
    await fragments.update(true);
    updateSelectionStatusBar();
    document.getElementById('infoPanel')?.classList.add('panel-hidden');
  };

  const selectPanels = async (
    localId: number,
    modelId?: string,
    options: { mode?: 'replace' | 'toggle'; skipCamera?: boolean; skipInfoPanelRefresh?: boolean } = {
      mode: 'replace',
    }
  ) => {
    const resolved = await resolvePanelHighlightIds(localId, modelId);
    if (!resolved) return;

    const { modelId: mid, panelLocalId, fragmentIds, bimsfKey } = resolved;
    const display =
      (bimsfKey && bimsfDisplayByKey.get(bimsfKey)) ||
      localIdPanelMap.get(panelLocalId)?.name ||
      localIdPanelMap.get(panelLocalId)?.tag ||
      `Panel ${panelLocalId}`;

    const buildEntries = (): PanelSelectionEntry[] => {
      if (!bimsfKey) {
        return [{ modelId: mid, panelLocalId, fragmentIds, name: display }];
      }
      const byModel = bimsfIndex.get(bimsfKey);
      if (!byModel?.size) {
        return [{ modelId: mid, panelLocalId, fragmentIds, name: display, bimsfKey }];
      }
      const entries: PanelSelectionEntry[] = [];
      for (const [modelKey, ids] of byModel) {
        if (!ids.length) continue;
        entries.push({
          modelId: modelKey,
          panelLocalId: canonicalLocalIdForBimsf(modelKey, bimsfKey, ids[0]),
          fragmentIds: [...new Set(ids)],
          name: display,
          bimsfKey,
        });
      }
      return entries.length ? entries : [{ modelId: mid, panelLocalId, fragmentIds, name: display, bimsfKey }];
    };

    const idx = findSelectedPanelIndex(mid, panelLocalId, bimsfKey);

    if (options.mode === 'toggle') {
      if (idx >= 0) {
        if (bimsfKey) {
          selectedPanels = selectedPanels.filter((p) => p.bimsfKey !== bimsfKey);
        } else {
          selectedPanels.splice(idx, 1);
        }
      } else {
        selectedPanels.push(...buildEntries());
      }
    } else {
      selectedPanels = buildEntries();
    }

    if (selectedPanels.length === 0) {
      await clearPanelSelection();
      return;
    }

    await applySelectionHighlight();
    updateSelectionStatusBar();
    if (!options.skipInfoPanelRefresh) {
      void showSelectionInfoPanel();
    }
    if (!options.skipCamera) {
      await focusCameraOnLocalIds(fragmentIds, { closer: 0.9 });
    }

  };

  // Project Browser Tree → 3D panel click (must be after selectPanels exists)
  (window as any).__uniqubeViewer = {
    ...(window as any).__uniqubeViewer,
    selectPanelByExpressId: async (
      expressId: number,
      modelId?: string,
      panelData?: any
    ) => {
      const id = Number(expressId);
      if (!Number.isFinite(id)) {
        console.warn('selectPanelByExpressId: invalid expressId', expressId);
        return;
      }
      if (panelData) {
        panelDataCache.set(panelData.id || String(id), panelData);
        localIdPanelMap.set(id, panelData);
      }
      console.log(`🎯 Browser tree select expressId=${id} modelHint=${modelId || '(none)'}`);

      // Try hinted model first, then search all loaded models (map keys may differ from DB ids)
      let resolved = await resolvePanelHighlightIds(id, modelId);
      if (!resolved) {
        resolved = await resolvePanelHighlightIds(id, undefined);
      }
      if (!resolved) {
        console.warn(`⚠️ Panel expressId ${id} not found in loaded 3D models — cannot highlight`);
        return;
      }

      await selectPanels(id, resolved.modelId, { mode: 'replace' });
    },
    toggleBimsfDiscipline: async (
      panelKey: string,
      disc: DisciplineKey,
      enabled: boolean
    ) => {
      await toggleBimsfDiscipline(
        String(panelKey || '').toLowerCase(),
        disc,
        enabled,
        true
      );
    },
    selectBimsfPanelAllDisciplines: async (panelKey: string, exclusive = true) => {
      await selectBimsfPanelAllDisciplines(String(panelKey || '').toLowerCase(), exclusive);
    },
    highlightArchitecturalLayer: async (
      layer: 'acp' | 'doorsWindows',
      exclusive = true
    ) => highlightArchitecturalLayer(layer, exclusive),
    highlightBimsfNeighbors: async (panelKey: string) =>
      highlightBimsfNeighbors(String(panelKey || '').toLowerCase()),
    toggleBimsfConnectors: async (panelKey: string, enabled: boolean) =>
      toggleBimsfConnectors(String(panelKey || '').toLowerCase(), enabled, true),
    isBimsfConnectorKey: (k: string) => isBimsfConnectorKey(String(k || '').toLowerCase()),
    getBimsfNeighborFocus: () => bimsfNeighborFocusKey,
    getBimsfConnectorFocus: () => [...bimsfConnectorFocusKeys],
    getBimsfAvailableDisciplines: (panelKey: string) =>
      [...getDisciplinesForPanel(String(panelKey || '').toLowerCase())],
    getBimsfPanelKeys: () =>
      [...bimsfIndex.keys()].map((k) => ({
        key: k,
        display: bimsfDisplayByKey.get(k) || k,
        disciplines: [...getDisciplinesForPanel(k)],
        isConnector: isBimsfConnectorKey(k),
      })),
    getBimsfChecked: () => {
      const out: Record<string, string[]> = {};
      for (const [k, set] of bimsfChecked) out[k] = [...set];
      return out;
    },
    enterInstallSequence,
    goInstallSequence,
    exitInstallSequence,
    getInstallSequenceState,
  };

  // Duplicate helper block removed; hoisted function declarations above are used

  // Focus the camera on a set of localIds (across all loaded models)
  async function focusCameraOnLocalIds(
    localIds: number[],
    opts?: { padding?: number; closer?: number; minDistance?: number }
  ) {
    if (!localIds || localIds.length === 0) return;

    const padding = opts?.padding ?? 1.15; // 15% padding
    const closer = opts?.closer ?? 0.9;    // move a bit closer than perfect fit
    const minDistance = opts?.minDistance ?? 2;

    // 1) Union the boxes of only the selected IDs across all models
    let hasAny = false;
    const union = new THREE.Box3();
    for (const [_, m] of models.entries()) {
      try {
        const boxes = await m.getBoxes(localIds);
        if (boxes && boxes.length) {
          for (const b of boxes) {
            if (!b.isEmpty()) {
              union.union(b);
              hasAny = true;
            }
          }
        }
      } catch (e) {
        // Some ids may not belong to this model; ignore
      }
    }

    if (!hasAny) return;

    const center = new THREE.Vector3();
    union.getCenter(center);
    const size = new THREE.Vector3();
    union.getSize(size);

    const controls: any = world.camera.controls as any;

    // 2) Prefer fitToBox if available (camera-controls provides this)
    if (controls && typeof controls.fitToBox === "function") {
      await controls.fitToBox(union, true, {
        paddingLeft: 0.06,
        paddingRight: 0.06,
        paddingTop: 0.06,
        paddingBottom: 0.06,
      });

      // Move slightly closer along view direction
      const cam = world.camera.three as THREE.PerspectiveCamera;
      const currentPos = cam.position.clone();
      const curDist = currentPos.distanceTo(center);
      // Always switch to a pleasant diagonal angle to better see distributed panels
      const diagDir = new THREE.Vector3(0.7, 0.45, 0.7).normalize();
      const newPos = center.clone().add(diagDir.multiplyScalar(Math.max(curDist * closer, minDistance)));
      controls.setLookAt(newPos.x, newPos.y, newPos.z, center.x, center.y, center.z, true);
    } else {
      // 3) Fallback: compute distance from FOV and setLookAt
      const cam = world.camera.three as THREE.PerspectiveCamera;
      const vfov = THREE.MathUtils.degToRad(cam.fov);
      const aspect = cam.aspect || (window.innerWidth / window.innerHeight);
      const distanceForHeight = (size.y * 0.5) / Math.tan(vfov / 2);
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
      const distanceForWidth = (size.x * 0.5) / Math.tan(hfov / 2);
      const fitDistance = Math.max(distanceForHeight, distanceForWidth, size.z) * padding;

      // Move slightly closer than the exact fit distance
      const camPos = cam.position.clone();
      const dir = camPos.sub(center).normalize();
      const newPos = center.clone().add(dir.multiplyScalar(Math.max(fitDistance * closer, minDistance)));
      world.camera.controls.setLookAt(newPos.x, newPos.y, newPos.z, center.x, center.y, center.z, true);
    }

    await fragments.update(true);
  }

  const flyCameraToInstallPanel = async (index: number, quick = false) => {
    const key = installSequenceKeys[index];
    if (!key) return;
    const box = await ensureBimsfPanelBounds(key);
    if (!box || box.isEmpty()) return;

    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z, 0.8);
    const dist = Math.max(span * 2.05, size.length() * 1.0, 4.5);

    const faceYaw = size.x >= size.z ? Math.PI / 2 : 0;
    const orbit = ((index % 8) - 3.5) * (Math.PI / 28);
    const yaw = faceYaw + orbit;
    const pitch = 0.48;
    const offset = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch) + 0.1,
      Math.cos(yaw) * Math.cos(pitch)
    )
      .normalize()
      .multiplyScalar(dist);

    const camPos = center.clone().add(offset);
    const lookAt = center.clone();
    lookAt.y += size.y * 0.06;

    const controls: any = world.camera.controls as any;
    const prevSmooth = controls?.smoothTime;
    if (typeof prevSmooth === 'number') controls.smoothTime = quick ? 0.12 : 0.28;
    try {
      const result = controls?.setLookAt?.(
        camPos.x,
        camPos.y,
        camPos.z,
        lookAt.x,
        lookAt.y,
        lookAt.z,
        true
      );
      if (!quick && result && typeof result.then === 'function') await result;
    } finally {
      if (typeof prevSmooth === 'number') controls.smoothTime = prevSmooth;
    }
  };

  const flyCameraToFullBuilding = async (quick = false) => {
    await alignFederatedModelFrames();
    const box = computeRenderedModelsBox();
    if (box.isEmpty()) return;
    ensureViewerClipPlanes(box);

    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const dist = Math.max(size.length() * 1.05, Math.max(size.x, size.z) * 1.45, 14);
    const offset = new THREE.Vector3(0.78, 0.5, 0.72).normalize().multiplyScalar(dist);
    const camPos = center.clone().add(offset);
    const lookAt = center.clone();
    lookAt.y += size.y * 0.02;

    const controls: any = world.camera.controls as any;
    const prevSmooth = controls?.smoothTime;
    if (typeof prevSmooth === 'number') controls.smoothTime = quick ? 0.22 : 0.45;
    try {
      const result = controls?.setLookAt?.(
        camPos.x,
        camPos.y,
        camPos.z,
        lookAt.x,
        lookAt.y,
        lookAt.z,
        true
      );
      if (result && typeof result.then === 'function') await result;
    } finally {
      if (typeof prevSmooth === 'number') controls.smoothTime = prevSmooth;
    }
  };

  const emitInstallSequenceState = () => {
    try {
      window.dispatchEvent(
        new CustomEvent('uniqube-install-sequence', { detail: getInstallSequenceState() })
      );
    } catch {
      /* ignore */
    }
  };

  const waitInstallPlay = (ms: number, token: number) =>
    new Promise<boolean>((resolve) => {
      window.setTimeout(() => {
        resolve(installPlaying && token === installPlayToken && installSequenceActive);
      }, ms);
    });

  const pauseInstallSequence = () => {
    installPlaying = false;
    installPlayToken += 1;
    emitInstallSequenceState();
    return { ok: true as const, ...getInstallSequenceState() };
  };

  const playInstallSequence = async () => {
    if (!installSequenceActive || !installSequenceKeys.length) {
      return { ok: false as const, error: 'Install sequence not active', ...getInstallSequenceState() };
    }
    if (installPlaying) {
      return pauseInstallSequence();
    }

    installPlaying = true;
    const token = ++installPlayToken;
    emitInstallSequenceState();

    try {
      if (installSequenceIndex >= installSequenceKeys.length) {
        installPlayAdvancing = true;
        await goInstallSequence('goto', 0);
        installPlayAdvancing = false;
        if (!(installPlaying && token === installPlayToken)) {
          return { ok: true as const, ...getInstallSequenceState() };
        }
      }

      if (installSequenceIndex < installSequenceKeys.length) {
        void flyCameraToInstallPanel(installSequenceIndex, true);
      }

      while (
        installPlaying &&
        token === installPlayToken &&
        installSequenceActive &&
        installSequenceIndex < installSequenceKeys.length
      ) {
        const goingToFinale = installSequenceIndex === installSequenceKeys.length - 1;
        installPlayAdvancing = true;
        await goInstallSequence('next', undefined, { fast: !goingToFinale });
        installPlayAdvancing = false;
        if (!(installPlaying && token === installPlayToken)) break;
        if (installSequenceIndex < installSequenceKeys.length) {
          void flyCameraToInstallPanel(installSequenceIndex, true);
        }
        if (!(await waitInstallPlay(goingToFinale ? 320 : 140, token))) break;
      }
    } catch (e) {
      console.warn('playInstallSequence:', e);
    } finally {
      if (token === installPlayToken) {
        installPlaying = false;
        emitInstallSequenceState();
      }
    }

    return { ok: true as const, ...getInstallSequenceState() };
  };

  (window as any).__uniqubeViewer = {
    ...((window as any).__uniqubeViewer || {}),
    playInstallSequence,
    pauseInstallSequence,
  };

  // Keep the whole model in view but center the framing toward the selected items.
  // Useful when selected panels are spread out: we use the model's distance but aim near the selection.
  const focusCameraForDistributedSelection = async (
    localIds: number[],
    opts?: { padding?: number; farther?: number; aimBias?: number; minDistance?: number }
  ) => {
    if (!localIds || localIds.length === 0) return;

    const padding = opts?.padding ?? 1.1;     // small padding for full model fit
    const farther = opts?.farther ?? 1.2;     // back off more than perfect fit
    const aimBias = opts?.aimBias ?? 0.25;    // how much to bias target toward model center (0..1)
    const minDistance = opts?.minDistance ?? 5;

    // Build union box of entire model(s)
    await alignFederatedModelFrames();
    const modelBox = computeRenderedModelsBox();
    if (modelBox.isEmpty()) return;
    ensureViewerClipPlanes(modelBox);

    // Build union box of selected items
    let selectedBox = new THREE.Box3();
    let hasSelected = false;
    for (const [_, m] of models.entries()) {
      try {
        const boxes = await m.getBoxes(localIds);
        for (const b of boxes) {
          if (!b.isEmpty()) { selectedBox.union(b); hasSelected = true; }
        }
      } catch (e) { /* ignore ids not in this model */ }
    }
    if (!hasSelected) selectedBox = modelBox.clone();

    const modelCenter = new THREE.Vector3();
    modelBox.getCenter(modelCenter);
    const size = new THREE.Vector3();
    modelBox.getSize(size);

    const selectedCenter = new THREE.Vector3();
    selectedBox.getCenter(selectedCenter);

    // Aim a bit toward selection but keep bias to model center so the whole stays visible
    const aim = selectedCenter.clone().lerp(modelCenter, aimBias);

    const controls: any = world.camera.controls as any;
    if (controls && typeof controls.fitToBox === 'function') {
      // Fit to whole model to compute a safe distance first
      await controls.fitToBox(modelBox, true, {
        paddingLeft: 0.08, paddingRight: 0.08, paddingTop: 0.08, paddingBottom: 0.08,
      });
      const cam = world.camera.three as THREE.PerspectiveCamera;
      const curDist = cam.position.distanceTo(modelCenter);
      const distance = Math.max(curDist * farther, minDistance);
      const diag = new THREE.Vector3(0.7, 0.45, 0.7).normalize();
      const newPos = aim.clone().add(diag.multiplyScalar(distance));
      controls.setLookAt(newPos.x, newPos.y, newPos.z, aim.x, aim.y, aim.z, true);
    } else {
      // Fallback: compute a safe distance from full model size
      const cam = world.camera.three as THREE.PerspectiveCamera;
      const vfov = THREE.MathUtils.degToRad(cam.fov);
      const aspect = cam.aspect || (window.innerWidth / window.innerHeight);
      const distanceForHeight = (size.y * 0.5) / Math.tan(vfov / 2);
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
      const distanceForWidth = (size.x * 0.5) / Math.tan(hfov / 2);
      const fitDistance = Math.max(distanceForHeight, distanceForWidth, size.z) * padding;
      const distance = Math.max(fitDistance * farther, minDistance);
      const diag = new THREE.Vector3(0.7, 0.45, 0.7).normalize();
      const newPos = aim.clone().add(diag.multiplyScalar(distance));
      world.camera.controls.setLookAt(newPos.x, newPos.y, newPos.z, aim.x, aim.y, aim.z, true);
    }

    await fragments.update(true);
  };

  // Focus the camera on the entire model(s) at a good isometric angle
  const focusCameraOnWholeModel = async (
    opts?: { padding?: number; closer?: number; minDistance?: number }
  ) => {
    const padding = opts?.padding ?? 1.1;   // small frame padding
    const closer = opts?.closer ?? 1.2;     // slightly farther than perfect fit
    const minDistance = opts?.minDistance ?? 5;

    await alignFederatedModelFrames();
    const combinedBbox = computeRenderedModelsBox();
    if (combinedBbox.isEmpty()) return;
    ensureViewerClipPlanes(combinedBbox);

    const center = new THREE.Vector3();
    combinedBbox.getCenter(center);
    const size = new THREE.Vector3();
    combinedBbox.getSize(size);

    const controls: any = world.camera.controls as any;
    if (controls && typeof controls.fitToBox === "function") {
      await controls.fitToBox(combinedBbox, true, {
        paddingLeft: 0.08,
        paddingRight: 0.08,
        paddingTop: 0.08,
        paddingBottom: 0.08,
      });

      const cam = world.camera.three as THREE.PerspectiveCamera;
      const currentPos = cam.position.clone();
      const dir = currentPos.clone().sub(center).normalize();
      const curDist = currentPos.distanceTo(center);
      const newPos = center.clone().add(dir.multiplyScalar(Math.max(curDist * closer, minDistance)));
      controls.setLookAt(newPos.x, newPos.y, newPos.z, center.x, center.y, center.z, true);
    } else {
      // Fallback: compute distance from FOV and use a diagonal angle
      const cam = world.camera.three as THREE.PerspectiveCamera;
      const vfov = THREE.MathUtils.degToRad(cam.fov);
      const aspect = cam.aspect || (window.innerWidth / window.innerHeight);
      const distanceForHeight = (size.y * 0.5) / Math.tan(vfov / 2);
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
      const distanceForWidth = (size.x * 0.5) / Math.tan(hfov / 2);
      const fitDistance = Math.max(distanceForHeight, distanceForWidth, size.z) * padding;

      const distance = Math.max(fitDistance * closer, minDistance);
      const cameraPos = new THREE.Vector3(
        center.x + distance * 0.7,
        center.y + distance * 0.45,
        center.z + distance * 0.7
      );
      world.camera.controls.setLookAt(
        cameraPos.x, cameraPos.y, cameraPos.z,
        center.x, center.y, center.z,
        true
      );
    }

    await fragments.update(true);
  };

  // Update info panel with node data
  const updateInfoPanel = (nodeData: TreeNodeData) => {
    const infoPanel = document.getElementById("infoPanel");
    const statusPanel = document.getElementById("statusPanel");
    const groupsPanel = document.getElementById("groupsPanel");

    if (!infoPanel) return;

    // Hide other panels when showing info panel
    if (statusPanel) {
      statusPanel.classList.add("panel-hidden");
    }
    if (groupsPanel) {
      groupsPanel.classList.add("panel-hidden");
    }

    // Show the info panel
    infoPanel.classList.remove("panel-hidden");
    const headerTitle = infoPanel.querySelector('#infoPanelHeader h3');
    if (headerTitle) headerTitle.textContent = 'Panel Information';

    // Update basic info in the info section
    const infoSection = infoPanel.querySelector(".info-section");
    if (infoSection) {
      infoSection.innerHTML = `
      <div class="info-row">
        <div class="info-label">Name</div>
        <div class="info-value">${nodeData.name ?? '-'}</div>
      </div>
      <div class="info-row">
        <div class="info-label">ID</div>
        <div class="info-value">${nodeData.localId ?? '-'}</div>
      </div>
      <div class="info-row">
        <div class="info-label">Type</div>
        <div class="info-value">${(nodeData as any).type ?? '-'}</div>
      </div>
      <div class="info-actions">
        <button id="show-qr-btn" class="info-action-btn" title="Show QR Code">
          <i class="fas fa-qrcode"></i>
        </button>
        <button id="show-submissions-btn" class="info-action-btn" title="View Submissions">
          <i class="fas fa-bell"></i>
          <span id="submission-count" class="notification-badge">0</span>
        </button>
      </div>
    `;

      // Re-attach event listeners for QR and Submissions buttons
      const showQrBtnInPanel = infoSection.querySelector("#show-qr-btn");
      const showSubmissionsBtnInPanel = infoSection.querySelector("#show-submissions-btn");

      if (showQrBtnInPanel) {
        showQrBtnInPanel.addEventListener("click", () => {
          if (nodeData.localId) {
            showQRCode(nodeData.localId);
          }
        });
      }

      if (showSubmissionsBtnInPanel) {
        showSubmissionsBtnInPanel.addEventListener("click", () => {
          if (nodeData.localId) {
            showSubmissionsModal(nodeData.localId);
          }
        });

        // Fetch and show badge for unread submissions
        if (nodeData.localId) {
          const panelData = localIdPanelMap.get(nodeData.localId);
          if (panelData && panelData.id) {
            fetchAndDisplaySubmissionBadge(nodeData.localId, panelData.id);
          }
        }
      }
    }

    // Update groups and status sections
    updateElementInfoPanel(nodeData);
  };

  // NEW: Fetch tree structure from database (optimized)
  // Fetch panels for a specific storey (Lazy Loading)
  const fetchPanelsForStorey = async (projectId: string, modelId: string, storeyName: string, page: number = 1, limit: number = 50, signal?: AbortSignal) => {
    try {
      const token = localStorage.getItem('auth_token');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const queryParams = new URLSearchParams({
        page: page.toString(),
        limit: limit.toString(),
        modelId: modelId,
        storey: storeyName
      });

      const response = await fetch(`${API_BASE_URL}/panels/${projectId}?${queryParams.toString()}`, {
        method: 'GET',
        headers: headers,
        signal: signal,
      });

      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      const data = await response.json();

      // Map backend data to frontend model
      if (data.panels) {
        data.panels = data.panels.map((p: any) => ({
          ...p,
          type: p.element?.ifcType || p.objectType || p.type || 'Unknown',
          localId: p.element?.expressId || (p.metadata?.ifcElementId ? parseInt(p.metadata.ifcElementId) : (p.element?.id || null))
        }));
      }

      return {
        panels: data.panels,
        total: data.pagination?.total || data.total || 0,
        page: data.pagination?.page || 1,
        totalPages: data.pagination?.totalPages || 1
      };
    } catch (error) {
      console.error('Error fetching panels for storey:', error);
      return null;
    }
  };

  const comparePanelNames = (a: string, b: string) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

  const getStoreyKeysFromSelection = () => {
    const keys = new Map<string, { modelId: string; storeyName: string }>();
    for (const entry of selectedPanels) {
      const panelData = localIdPanelMap.get(entry.panelLocalId);
      const storeyName = panelData?.metadata?.storeyName || 'Unknown Storey';
      const key = `${entry.modelId}::${storeyName}`;
      keys.set(key, { modelId: entry.modelId, storeyName });
    }
    return [...keys.values()];
  };

  const fetchAllPanelsForStorey = async (
    projectId: string,
    modelId: string,
    storeyName: string
  ) => {
    const allPanels: any[] = [];
    let page = 1;
    const limit = 100;

    while (true) {
      const result = await fetchPanelsForStorey(projectId, modelId, storeyName, page, limit);
      if (!result?.panels?.length) break;
      allPanels.push(...result.panels);
      if (page >= (result.totalPages || 1) || result.panels.length < limit) break;
      page += 1;
    }

    return allPanels;
  };

  const isPanelInSelection = (modelId: string, panelLocalId: number) => {
    const key = findBimsfPanelKey(modelId, panelLocalId);
    return findSelectedPanelIndex(modelId, panelLocalId, key || undefined) >= 0;
  };

  const filterMultiSelectList = (query: string) => {
    const list = document.getElementById('multi-select-checkbox-list');
    const noResults = document.getElementById('multi-select-no-results');
    if (!list) return;

    const q = query.trim().toLowerCase();
    let visibleCount = 0;

    list.querySelectorAll('.multi-select-checkbox-item').forEach((item) => {
      const el = item as HTMLElement;
      const text = el.dataset.searchText || '';
      const match = !q || text.includes(q);
      el.classList.toggle('multi-select-filtered-out', !match);
      if (match) visibleCount += 1;
    });

    list.querySelectorAll('.multi-select-storey-group').forEach((group) => {
      const el = group as HTMLElement;
      const hasVisible = !!group.querySelector(
        '.multi-select-checkbox-item:not(.multi-select-filtered-out)'
      );
      el.classList.toggle('multi-select-filtered-out', !hasVisible);
    });

    if (noResults) {
      noResults.classList.toggle('panel-hidden', visibleCount > 0 || !q);
    }
  };

  const attachMultiSelectSearchHandler = () => {
    const searchInput = document.getElementById('multi-select-search') as HTMLInputElement | null;
    if (!searchInput) return;

    searchInput.addEventListener('input', () => {
      filterMultiSelectList(searchInput.value);
    });
  };

  const attachMultiSelectCheckboxHandlers = (container: HTMLElement) => {
    container.onchange = async (e) => {
      const target = e.target as HTMLElement;
      if (target.tagName !== 'INPUT' || (target as HTMLInputElement).type !== 'checkbox') return;

      const input = target as HTMLInputElement;
      const modelId = input.dataset.modelId;
      const localId = parseInt(input.dataset.localId || '', 10);
      if (!modelId || !localId) return;

      const currentlySelected = isPanelInSelection(modelId, localId);
      if (input.checked === currentlySelected) return;

      await selectPanels(localId, modelId, {
        mode: 'toggle',
        skipCamera: true,
        skipInfoPanelRefresh: true,
      });

      if (uniquePanelCount() <= 1) {
        void showSelectionInfoPanel();
        return;
      }

      const countEl = document.getElementById('multi-select-count');
      if (countEl) {
        const n = uniquePanelCount();
        countEl.textContent = n === 1 ? '1 panel selected' : `${n} panels selected`;
      }
    };
  };

  const renderMultiSelectionInfoPanel = async () => {
    const infoPanel = document.getElementById('infoPanel');
    const infoSection = infoPanel?.querySelector('.info-section');
    const groupsList = document.getElementById('element-groups-list');
    const statusList = document.getElementById('element-status-list');
    if (!infoSection) return;

    infoSection.innerHTML = `
      <div class="info-row">
        <div class="info-label">Selection</div>
        <div class="info-value" id="multi-select-count">${uniquePanelCount()} panels selected</div>
      </div>
      <div class="multi-select-search-wrap">
        <i class="fas fa-search"></i>
        <input
          type="search"
          id="multi-select-search"
          class="multi-select-search"
          placeholder="Search panels…"
          autocomplete="off"
        />
      </div>
      <div id="multi-select-checkbox-list" class="multi-select-checkbox-list">
        <div class="multi-select-loading"><i class="fas fa-spinner fa-spin"></i> Loading panels…</div>
      </div>
      <div id="multi-select-no-results" class="multi-select-no-results panel-hidden">No panels match your search.</div>
      <p class="multi-select-hint">Check or uncheck panels to add or remove from the selection.</p>
    `;

    if (groupsList) {
      groupsList.innerHTML =
        '<p class="multi-select-side-hint">Select one panel to manage groups.</p>';
    }
    if (statusList) {
      statusList.innerHTML =
        '<p class="multi-select-side-hint">Select one panel to manage statuses.</p>';
    }

    attachMultiSelectSearchHandler();

    const listContainer = document.getElementById('multi-select-checkbox-list');
    if (!listContainer || !projectIdFromUrl) return;

    const storeyKeys = getStoreyKeysFromSelection();
    const panelMap = new Map<string, any>();

    for (const entry of selectedPanels) {
      const key = `${entry.modelId}::${entry.panelLocalId}`;
      panelMap.set(key, {
        modelId: entry.modelId,
        localId: entry.panelLocalId,
        name: entry.name || `Panel ${entry.panelLocalId}`,
        storeyName:
          localIdPanelMap.get(entry.panelLocalId)?.metadata?.storeyName || 'Selected panels',
      });
    }

    try {
      for (const { modelId, storeyName } of storeyKeys) {
        const panels = await fetchAllPanelsForStorey(projectIdFromUrl, modelId, storeyName);
        for (const panel of panels) {
          const localId =
            panel.localId ||
            panel.element?.expressId ||
            (panel.metadata?.ifcElementId ? parseInt(panel.metadata.ifcElementId, 10) : null);
          if (!localId) continue;
          const key = `${modelId}::${localId}`;
          if (!panelMap.has(key)) {
            panelMap.set(key, {
              modelId,
              localId,
              name: panel.name || panel.tag || `Panel ${localId}`,
              storeyName: panel.metadata?.storeyName || storeyName,
            });
          }
          if (!localIdPanelMap.has(localId)) {
            localIdPanelMap.set(localId, panel);
          }
        }
      }
    } catch (error) {
      console.error('Failed to load panels for multi-select list:', error);
    }

    const grouped = new Map<string, any[]>();
    for (const panel of panelMap.values()) {
      const groupKey = `${panel.modelId}::${panel.storeyName}`;
      if (!grouped.has(groupKey)) grouped.set(groupKey, []);
      grouped.get(groupKey)!.push(panel);
    }

    const sortedGroups = [...grouped.entries()].sort((a, b) => {
      const [, storeyA] = a[0].split('::');
      const [, storeyB] = b[0].split('::');
      return comparePanelNames(storeyA, storeyB);
    });

    if (!sortedGroups.length) {
      listContainer.innerHTML =
        '<p class="multi-select-side-hint">No panels available for this selection.</p>';
      return;
    }

    listContainer.innerHTML = sortedGroups
      .map(([groupKey, panels]) => {
        const [, storeyName] = groupKey.split('::');
        const sortedPanels = [...panels].sort((a, b) => comparePanelNames(a.name, b.name));
        const items = sortedPanels
          .map((panel) => {
            const checked = isPanelInSelection(panel.modelId, panel.localId);
            const searchText = `${panel.name} ${storeyName}`.toLowerCase();
            return `
              <label class="multi-select-checkbox-item" data-search-text="${searchText.replace(/"/g, '&quot;')}">
                <input
                  type="checkbox"
                  ${checked ? 'checked' : ''}
                  data-model-id="${panel.modelId}"
                  data-local-id="${panel.localId}"
                />
                <span class="multi-select-checkbox-label">${panel.name}</span>
              </label>
            `;
          })
          .join('');

        const showStoreyHeading = sortedGroups.length > 1 || storeyKeys.length > 1;
        return `
          <div class="multi-select-storey-group">
            ${showStoreyHeading ? `<div class="multi-select-storey-title">${storeyName}</div>` : ''}
            ${items}
          </div>
        `;
      })
      .join('');

    attachMultiSelectCheckboxHandlers(listContainer);

    const searchInput = document.getElementById('multi-select-search') as HTMLInputElement | null;
    if (searchInput?.value) {
      filterMultiSelectList(searchInput.value);
    }
  };

  const treeResetBtn = document.getElementById("tree-reset-btn");

  // Selection tool toggle and picking
  const selectionBtn = document.getElementById('selection-tool-btn');
  let selectionActive = false;
  let selectionHandler: any = null;
  if (selectionBtn) {
    const casters = components.get(OBC.Raycasters);
    const caster = casters.get(world);
    selectionBtn.addEventListener('click', () => {
      selectionActive = !selectionActive;
      selectionBtn.classList.toggle('active', selectionActive);
      if (selectionActive) {
        console.log('🖱️ Selection tool enabled (double-click model to select)');
        selectionHandler = async (ev: MouseEvent) => {
          const canvas = (world.renderer?.three as any)?.domElement as HTMLCanvasElement | undefined;
          if (!canvas) {
            console.warn('No renderer canvas found for picking');
            return;
          }
          if (ev.type !== 'dblclick') return;
          ev.preventDefault();
          ev.stopPropagation();
          const additive = ev.ctrlKey || ev.metaKey;
          console.log(
            `🖱️ Double-click for selection at ${ev.clientX}, ${ev.clientY}${additive ? ' (add/remove)' : ''}`
          );
          const rect = canvas.getBoundingClientRect();
          const ndc = new THREE.Vector2(
            ((ev.clientX - rect.left) / rect.width) * 2 - 1,
            -((ev.clientY - rect.top) / rect.height) * 2 + 1,
          );
          const px = new THREE.Vector2(
            ev.clientX - rect.left,
            ev.clientY - rect.top,
          );
          console.log('📐 NDC:', ndc.x.toFixed(3), ndc.y.toFixed(3), ' PX:', Math.round(px.x), Math.round(px.y));

          // Try caster first — only accept hits on visible models
          try {
            const result = await caster.castRay();
            if (result && typeof (result as any).localId === 'number') {
              const hitLocalId = (result as any).localId as number;
              let ownerKey: string | undefined;
              for (const [key, m] of models.entries()) {
                if (!isModelVisibleForPick(key, m)) continue;
                try {
                  const boxes = await m.getBoxes([hitLocalId]);
                  if (boxes && boxes.length > 0 && !boxes[0].isEmpty()) {
                    ownerKey = key;
                    break;
                  }
                } catch { /* ignore */ }
              }
              if (ownerKey) {
                console.log('Raycasters hit (visible model):', hitLocalId, ownerKey);
                await selectElementByLocalId(hitLocalId, ownerKey, {
                  mode: additive ? 'toggle' : 'replace',
                });
                return;
              }
              console.log('Raycasters hit hidden/invisible model — falling back to manual pick');
            }
          } catch (e) {
            // ignore and fall back to manual model.raycast
          }

          // Manual raycast against each VISIBLE loaded model; pick closest
          let best: { localId: number; distance: number; modelId: string } | null = null;
          for (const [modelKey, m] of models.entries()) {
            if (!isModelVisibleForPick(modelKey, m)) continue;
            try {
              let hit = await m.raycast({
                camera: world.camera.three,
                dom: canvas,
                mouse: ndc,
              } as any);
              if (!hit) {
                // Try pixel coordinates in case implementation expects them
                hit = await m.raycast({
                  camera: world.camera.three,
                  dom: canvas,
                  mouse: px,
                } as any);
              }
              if (hit && typeof (hit as any).localId === 'number') {
                const dist = (hit as any).distance ?? (hit as any).rayDistance ?? 0;
                if (!best || dist < best.distance) {
                  best = {
                    localId: (hit as any).localId,
                    distance: dist,
                    modelId: modelKey,
                  };
                }
              }
            } catch (e) {
              // ignore models without the id
            }
          }
          if (best) {
            console.log('Manual raycast hit:', best.localId, 'dist:', best.distance, best.modelId);
            await selectElementByLocalId(best.localId, best.modelId, {
              mode: additive ? 'toggle' : 'replace',
            });
          } else {
            console.log('No element hit');
          }
        };
        const canvas = (world.renderer?.three as any)?.domElement as HTMLCanvasElement | undefined;
        if (canvas) canvas.addEventListener('dblclick', selectionHandler);
      } else {
        const canvas = (world.renderer?.three as any)?.domElement as HTMLCanvasElement | undefined;
        if (selectionHandler && canvas) canvas.removeEventListener('dblclick', selectionHandler);
        selectionHandler = null;
        console.log('🛑 Selection tool disabled');
      }
    });
  }

  document.getElementById('clear-selection-btn')?.addEventListener('click', () => {
    clearPanelSelection();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && selectedPanels.length > 0) {
      clearPanelSelection();
    }
  });

  // Hide layers: UI may group under Architecture, but geometry often lives
  // on the Structure model (e.g. SheathingPanel) — allow both where needed.
  type HideLayer = 'sheathing' | 'walls' | 'floors' | 'acp' | 'doorsWindows';

  const LAYER_DISCIPLINES: Record<HideLayer, DisciplineKey[]> = {
    sheathing: ['structure', 'architecture'],
    walls: ['structure', 'architecture'],
    floors: ['structure', 'architecture'],
    acp: ['architecture'],
    doorsWindows: ['architecture', 'structure'],
  };

  const isSheathingMark = (value: unknown): boolean => {
    const s = String(value || '').trim();
    if (!s) return false;
    if (/sheathingpanel/i.test(s)) return true;
    if (/^SH[\d_-]/i.test(s)) return true;
    return false;
  };

  const isWallMark = (value: unknown): boolean => {
    const s = String(value || '').trim();
    if (!s) return false;
    if (/^basic\s*wall/i.test(s)) return true;
    if (/\bwallstandardcase\b/i.test(s)) return true;
    if (/^ifcwall/i.test(s)) return true;
    if (/^basic wall:/i.test(s)) return true;
    return false;
  };

  const isFloorMark = (value: unknown): boolean => {
    const s = String(value || '').trim();
    if (!s) return false;
    // Floor:Generic - 16":… / IfcSlab / Slab
    if (/^floor:/i.test(s)) return true;
    if (/^floor\b/i.test(s) && !/floorpanel/i.test(s) && !/floorparams/i.test(s)) return true;
    if (/^ifcslab/i.test(s)) return true;
    if (/\bslabstandardcase\b/i.test(s)) return true;
    if (/^slab$/i.test(s)) return true;
    return false;
  };

  const isAcpMark = (value: unknown): boolean => {
    const s = String(value || '').trim();
    if (!s) return false;
    if (/\bacp\b/i.test(s)) return true;
    if (/^ifcmember/i.test(s)) return true;
    if (/elementassembly/i.test(s)) return true;
    if (/^member:/i.test(s)) return true;
    return false;
  };

  const isDoorsWindowsMark = (value: unknown): boolean => {
    const s = String(value || '').trim();
    if (!s) return false;
    if (/^ifcdoor/i.test(s)) return true;
    if (/^ifcwindow/i.test(s)) return true;
    if (/doorstandardcase/i.test(s)) return true;
    if (/windowstandardcase/i.test(s)) return true;
    if (/^door:/i.test(s)) return true;
    if (/^window:/i.test(s)) return true;
    return false;
  };

  const layerMatchers: Record<HideLayer, (v: unknown) => boolean> = {
    sheathing: isSheathingMark,
    walls: isWallMark,
    floors: isFloorMark,
    acp: isAcpMark,
    doorsWindows: isDoorsWindowsMark,
  };

  const matchLayer = (layer: HideLayer, values: unknown[]): boolean =>
    values.some(layerMatchers[layer]);

  const modelMatchesLayerDiscipline = (modelKey: string, layer: HideLayer): boolean => {
    const want = LAYER_DISCIPLINES[layer];
    const got = modelDisciplineById.get(modelKey);
    // Unknown category (legacy / untagged): still allow scan
    if (!got) return true;
    return want.includes(got);
  };

  const panelCategoryMatchesLayer = (category: string, layer: HideLayer): boolean => {
    const want = LAYER_DISCIPLINES[layer];
    const c = (category || '').toUpperCase();
    if (!c) return true;
    let disc: DisciplineKey | null = null;
    if (c === 'STRUCTURE' || c === 'STRUCTURAL') disc = 'structure';
    else if (c === 'ARCHITECTURE' || c === 'ARCHITECTURAL' || c === 'ARCH') disc = 'architecture';
    else if (c === 'MEP' || c === 'ELECTRICAL') disc = 'mep';
    if (!disc) return true;
    return want.includes(disc);
  };

  const attrValue = (node: any): string => {
    if (node == null) return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (typeof node === 'object' && 'value' in node) return String((node as any).value ?? '');
    return '';
  };

  const resolvePanelLocalId = (panel: any): number | null => {
    const raw =
      panel?.metadata?.ifcElementId ??
      panel?.element?.expressId ??
      panel?.localId ??
      null;
    if (raw === null || raw === undefined || raw === '') return null;
    const id = typeof raw === 'number' ? raw : parseInt(String(raw), 10);
    return Number.isFinite(id) ? id : null;
  };

  const findLoadedModelForPanel = (
    modelId: string
  ): { key: string; model: FRAGS.FragmentsModel } | null => {
    if (!modelId) return null;
    const direct = models.get(modelId);
    if (direct) return { key: modelId, model: direct };
    for (const [key, model] of models.entries()) {
      if (key.startsWith(`${modelId}__rev_`)) return { key, model };
    }
    return null;
  };

  const expandIdsForVisibility = async (
    model: FRAGS.FragmentsModel,
    modelKey: string,
    seedIds: number[]
  ): Promise<number[]> => {
    const out = new Set<number>(seedIds.filter((id) => Number.isFinite(id)));
    try {
      const children = await model.getItemsChildren([...out]);
      for (const id of children || []) out.add(id);
    } catch { /* optional */ }
    try {
      const cacheKey = (model as any).modelId || modelKey || 'default';
      let spatialStructure = spatialStructureCache.get(cacheKey);
      if (!spatialStructure) {
        spatialStructure = await model.getSpatialStructure();
        spatialStructureCache.set(cacheKey, spatialStructure);
      }
      if (spatialStructure) {
        for (const id of [...out]) {
          for (const related of collectParentAndChildIds(spatialStructure, id)) {
            out.add(related);
          }
        }
      }
    } catch { /* optional */ }
    return [...out];
  };

  const collectLayerIdsFromModel = async (
    model: FRAGS.FragmentsModel,
    layer: HideLayer
  ): Promise<number[]> => {
    const found = new Set<number>();
    const queries: Array<{ name: RegExp; value: RegExp }> =
      layer === 'sheathing'
        ? [
            { name: /^Name$/i, value: /SheathingPanel/i },
            { name: /^ObjectType$/i, value: /SheathingPanel/i },
            { name: /^Label$/i, value: /^SH[\d_-]/i },
            { name: /^Mark$/i, value: /^SH[\d_-]/i },
            { name: /^Tag$/i, value: /^SH[\d_-]/i },
          ]
        : layer === 'walls'
          ? [
              { name: /^Name$/i, value: /Basic\s*Wall/i },
              { name: /^ObjectType$/i, value: /Wall/i },
              { name: /^Name$/i, value: /^IfcWall/i },
            ]
          : layer === 'floors'
            ? [
                { name: /^Name$/i, value: /^Floor:/i },
                { name: /^Name$/i, value: /^Floor\b/i },
                { name: /^Name$/i, value: /^IfcSlab/i },
                { name: /^ObjectType$/i, value: /Slab/i },
              ]
            : layer === 'acp'
              ? [
                  { name: /^Name$/i, value: /\bACP\b/i },
                  { name: /^ObjectType$/i, value: /\bACP\b/i },
                  { name: /^Name$/i, value: /^Member:/i },
                  { name: /^Name$/i, value: /ElementAssembly/i },
                ]
              : [
                  { name: /^Name$/i, value: /^Door:/i },
                  { name: /^Name$/i, value: /^Window:/i },
                  { name: /^Name$/i, value: /^IfcDoor/i },
                  { name: /^Name$/i, value: /^IfcWindow/i },
                  { name: /^ObjectType$/i, value: /Door|Window/i },
                ];

    for (const q of queries) {
      try {
        const ids = await model.getItemsByQuery({
          attributes: { aggregation: 'inclusive', queries: [q] },
        });
        for (const id of ids || []) found.add(Number(id));
      } catch { /* attr missing */ }
    }

    if (layer === 'walls') {
      try {
        const byCat = await model.getItemsOfCategories([/IFCWALL/i, /WALLSTANDARDCASE/i]);
        for (const ids of Object.values(byCat || {})) {
          for (const id of ids || []) found.add(Number(id));
        }
      } catch { /* optional */ }
    }

    if (layer === 'floors') {
      try {
        const byCat = await model.getItemsOfCategories([/IFCSLAB/i, /SLABSTANDARDCASE/i]);
        for (const ids of Object.values(byCat || {})) {
          for (const id of ids || []) found.add(Number(id));
        }
      } catch { /* optional */ }
    }

    if (layer === 'acp') {
      try {
        const byCat = await model.getItemsOfCategories([
          /IFCMEMBER/i,
          /IFCELEMENTASSEMBLY/i,
        ]);
        for (const ids of Object.values(byCat || {})) {
          for (const id of ids || []) found.add(Number(id));
        }
      } catch { /* optional */ }
    }

    if (layer === 'doorsWindows') {
      try {
        const byCat = await model.getItemsOfCategories([
          /IFCDOOR/i,
          /IFCWINDOW/i,
          /DOORSTANDARDCASE/i,
          /WINDOWSTANDARDCASE/i,
        ]);
        for (const ids of Object.values(byCat || {})) {
          for (const id of ids || []) found.add(Number(id));
        }
      } catch { /* optional */ }
    }

    try {
      const geomIds =
        typeof (model as any).getItemsIdsWithGeometry === 'function'
          ? await (model as any).getItemsIdsWithGeometry()
          : ((await model.getItemsWithGeometry()) as any[]).map((g) =>
              typeof g === 'number' ? g : g?.localId
            );
      const localIds = (geomIds || []).filter((id: any) => Number.isFinite(Number(id))).map(Number);
      const BATCH = 300;
      for (let i = 0; i < localIds.length; i += BATCH) {
        const batch = localIds.slice(i, i + BATCH);
        const rows = await model.getItemsData(batch, {
          attributesDefault: false,
          attributes: ['Name', 'Tag', 'ObjectType', 'Label', 'Mark'],
        });
        for (let j = 0; j < rows.length; j++) {
          const row = rows[j] as any;
          if (!row) continue;
          if (
            matchLayer(layer, [
              attrValue(row.Name),
              attrValue(row.Tag),
              attrValue(row.ObjectType),
              attrValue(row.Label),
              attrValue(row.Mark),
            ])
          ) {
            found.add(batch[j]);
          }
        }
      }
    } catch (e) {
      console.warn(`Hide-layer geometry scan (${layer}) failed:`, e);
    }

    return [...found].filter((id) => Number.isFinite(id));
  };

  const fetchLayerIdsByModel = async (layer: HideLayer): Promise<Map<string, number[]>> => {
    const byModel = new Map<string, number[]>();

    for (const [modelKey, model] of models.entries()) {
      if (!modelMatchesLayerDiscipline(modelKey, layer)) continue;
      try {
        const ids = await collectLayerIdsFromModel(model, layer);
        if (ids.length) byModel.set(modelKey, ids);
      } catch (e) {
        console.warn(`Hide-layer scan failed (${layer}) for ${modelKey}:`, e);
      }
    }

    if (projectIdFromUrl) {
      try {
        const token = localStorage.getItem('auth_token');
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const response = await fetch(`/api/panels/${projectIdFromUrl}/filter-data`, { headers });
        if (response.ok) {
          const data = await response.json();
          for (const panel of data.panels || []) {
            const category = String(panel.model?.category || '');
            if (!panelCategoryMatchesLayer(category, layer)) continue;
            const meta = panel.metadata || {};
            const ifcType = panel.element?.ifcType || panel.objectType || '';
            if (
              !matchLayer(layer, [
                meta.Label,
                meta.label,
                meta.Mark,
                panel.tag,
                panel.name,
                panel.objectType,
                ifcType,
              ])
            ) {
              continue;
            }
            const localId = resolvePanelLocalId(panel);
            const modelId = panel.modelId || panel.model?.id;
            if (localId === null || !modelId) continue;
            const loaded = findLoadedModelForPanel(String(modelId));
            if (!loaded) continue;
            if (!modelMatchesLayerDiscipline(loaded.key, layer)) continue;
            const list = byModel.get(loaded.key) || [];
            list.push(localId);
            byModel.set(loaded.key, list);
          }
        }
      } catch (e) {
        console.warn(`Hide-layer DB merge (${layer}) failed:`, e);
      }
    }

    for (const [key, seedIds] of [...byModel.entries()]) {
      const model = models.get(key);
      if (!model) continue;
      byModel.set(key, await expandIdsForVisibility(model, key, [...new Set(seedIds)]));
    }

    console.log(
      `🧱 Hide ${layer}:`,
      [...byModel.entries()].map(([k, v]) => `${k.slice(0, 8)}…:${v.length}`).join(' | ') ||
        '(none)'
    );
    return byModel;
  };

  resolveArchLayerPanelIds = async (panelKey: string) => {
    const layer = ARCH_LAYER_PANEL_KEYS[panelKey];
    if (!layer) return null;
    return fetchLayerIdsByModel(layer);
  };

  findOverlappingArchIds = async (panelKey: string) => {
    const bounds = await ensureBimsfPanelBounds(panelKey);
    const out = new Map<string, number[]>();
    if (!bounds || bounds.isEmpty()) return out;
    const padded = bounds.clone().expandByScalar(0.15);
    const panelSize = new THREE.Vector3();
    padded.getSize(panelSize);
    const panelVol = Math.max(panelSize.x * panelSize.y * panelSize.z, 1e-6);
    if (!hideLayerIds.acp) {
      hideLayerIds.acp = await fetchLayerIdsByModel('acp');
    }
    const boxVolume = (box: THREE.Box3) => {
      const s = new THREE.Vector3();
      box.getSize(s);
      return Math.max(s.x * s.y * s.z, 1e-9);
    };
    const overlapVolume = (a: THREE.Box3, b: THREE.Box3) => {
      const i = a.clone().intersect(b);
      return i.isEmpty() ? 0 : boxVolume(i);
    };
    for (const [modelId, ids] of hideLayerIds.acp || []) {
      if (modelDisciplineById.get(modelId) !== 'architecture') continue;
      const model = models.get(modelId);
      if (!model || !ids.length) continue;
      try {
        const boxes = await model.getBoxes(ids);
        const scored: Array<{ id: number; overlap: number }> = [];
        for (let i = 0; i < ids.length; i++) {
          const box = boxes?.[i];
          if (!box || box.isEmpty() || !padded.intersectsBox(box)) continue;
          const overlap = overlapVolume(padded, box);
          const wallVol = boxVolume(box);
          if (overlap / wallVol < 0.35 && overlap / panelVol < 0.2) continue;
          scored.push({ id: ids[i], overlap });
        }
        scored.sort((a, b) => b.overlap - a.overlap);
        const hit = scored.slice(0, 4).map((row) => row.id);
        if (hit.length) out.set(modelId, [...new Set(hit)]);
      } catch {
        /* ignore */
      }
    }
    return out;
  };

  const updateHideLayersButtonUi = () => {
    const btn = document.getElementById('hide-layers-btn');
    if (!btn) return;
    const anyHidden =
      hideLayerState.sheathing ||
      hideLayerState.walls ||
      hideLayerState.floors ||
      hideLayerState.acp ||
      hideLayerState.doorsWindows;
    btn.classList.toggle('active', anyHidden);
    btn.setAttribute('aria-pressed', anyHidden ? 'true' : 'false');
    const sheathCb = document.getElementById('hide-layer-sheathing') as HTMLInputElement | null;
    const wallsCb = document.getElementById('hide-layer-walls') as HTMLInputElement | null;
    const floorsCb = document.getElementById('hide-layer-floors') as HTMLInputElement | null;
    const acpCb = document.getElementById('hide-layer-acp') as HTMLInputElement | null;
    const dwCb = document.getElementById('hide-layer-doors-windows') as HTMLInputElement | null;
    if (sheathCb) sheathCb.checked = !hideLayerState.sheathing;
    if (wallsCb) wallsCb.checked = !hideLayerState.walls;
    if (floorsCb) floorsCb.checked = !hideLayerState.floors;
    if (acpCb) acpCb.checked = !hideLayerState.acp;
    if (dwCb) dwCb.checked = !hideLayerState.doorsWindows;
  };

  const clearCategoryFiltersLight = async () => {
    for (const [_, model] of models.entries()) {
      try {
        await model.resetHighlight(undefined);
      } catch { /* ignore */ }
    }
  };

  const applyLayerVisibility = async (layer: HideLayer, hidden: boolean) => {
    if (hidden || !hideLayerIds[layer] || hideLayerIds[layer]!.size === 0) {
      hideLayerIds[layer] = await fetchLayerIdsByModel(layer);
    }
    const byModel = hideLayerIds[layer]!;
    let total = 0;
    for (const [modelId, ids] of byModel.entries()) {
      const model = models.get(modelId);
      if (!model || ids.length === 0) continue;
      const unique = [...new Set(ids)];
      const CHUNK = 400;
      for (let i = 0; i < unique.length; i += CHUNK) {
        await model.setVisible(unique.slice(i, i + CHUNK), !hidden);
      }
      total += unique.length;
    }
    try {
      await fragments.update(true);
    } catch { /* ignore */ }
    console.log(`${hidden ? '🙈 Hide' : '👁️ Show'} ${layer}: ${total} item(s)`);
    return total;
  };

  reapplyHiddenLayers = async () => {
    const layers = (Object.keys(hideLayerState) as Array<keyof typeof hideLayerState>).filter(
      (layer) => hideLayerState[layer]
    );
    if (!layers.length) return;
    for (const layer of layers) {
      await applyLayerVisibility(layer, true);
    }
  };

  restoreInstallBuildFilters = async () => {
    const saved = installSavedHideLayers;
    if (!saved) return;
    for (const layer of Object.keys(saved) as Array<keyof typeof hideLayerState>) {
      if (saved[layer] && !hideLayerState[layer]) {
        await applyLayerVisibility(layer, true);
        hideLayerState[layer] = true;
      }
    }
    updateHideLayersButtonUi();
    try {
      window.dispatchEvent(
        new CustomEvent('uniqube-hide-layers-sync', { detail: { ...hideLayerState } })
      );
    } catch {
      /* ignore */
    }
  };

  applyInstallCompleteStage = async (quick = false) => {
    installSavedHideLayers = { ...hideLayerState };

    await setAllInstallPanelsVisible(true);
    await setAllConnectorsVisible(true);
    await restoreNonSequenceGeometry(true);

    for (const layer of Object.keys(hideLayerState) as Array<keyof typeof hideLayerState>) {
      if (!hideLayerState[layer]) continue;
      await applyLayerVisibility(layer, false);
      hideLayerState[layer] = false;
    }
    updateHideLayersButtonUi();
    try {
      window.dispatchEvent(new CustomEvent('uniqube-hide-layers-reset'));
    } catch {
      /* ignore */
    }

    for (const disc of ['mep', 'structure', 'architecture'] as DisciplineKey[]) {
      if (!disciplineVisible[disc]) {
        await setDisciplineVisible(disc, true);
      }
    }

    const tasks: Promise<any>[] = [];
    for (const [, m] of models.entries()) tasks.push(m.resetHighlight(undefined));
    await Promise.all(tasks);
    try {
      await reapplyRevitColors();
    } catch {
      /* optional */
    }
    try {
      await fragments.update(true);
    } catch {
      /* ignore */
    }

    const projectConnectors = installProjectConnectorTotals.length
      ? installProjectConnectorTotals
      : [];
    const byMark: Record<string, number> = {};
    for (const row of projectConnectors) byMark[row.mark] = row.count;
    installCurrentDetails = {
      key: '__complete__',
      display: 'Complete building',
      container: 'All systems',
      elementCount: 0,
      structureCount: 0,
      mepCount: 0,
      architectureCount: 0,
      disciplines: ['architecture', 'mep', 'structure'],
      sizeLabel: null,
      adjacentCount: 0,
      adjacentNames: [],
      pallet: null,
      material: null,
      weight: null,
      location: null,
      objectType: null,
      floor: 0,
      connectors: {
        total: Object.values(byMark).reduce((s, n) => s + n, 0),
        byMark,
      },
    };

    await flyCameraToFullBuilding(quick);
  };

  const setHideLayer = async (layer: HideLayer, hidden: boolean) => {
    if (hidden) await clearCategoryFiltersLight();
    const count = await applyLayerVisibility(layer, hidden);
    hideLayerState[layer] = hidden;
    if (hidden && count === 0) {
      hideLayerState[layer] = false;
      hideLayerIds[layer] = null;
      updateHideLayersButtonUi();
      return { ok: false, count: 0 };
    }
    updateHideLayersButtonUi();
    return { ok: true, count };
  };

  (window as any).__uniqubeViewer = {
    ...(window as any).__uniqubeViewer,
    setHideLayer,
    getHideLayerState: () => ({ ...hideLayerState }),
    // back-compat
    toggleSheathingVisibility: async () => {
      await setHideLayer('sheathing', !hideLayerState.sheathing);
    },
    isSheathingHidden: () => hideLayerState.sheathing,
  };

  window.addEventListener('uniqube-hide-layers-reset', () => {
    hideLayerState = {
      sheathing: false,
      walls: false,
      floors: false,
      acp: false,
      doorsWindows: false,
    };
    hideLayerIds.sheathing = null;
    hideLayerIds.walls = null;
    hideLayerIds.floors = null;
    hideLayerIds.acp = null;
    hideLayerIds.doorsWindows = null;
    updateHideLayersButtonUi();
  });

  // Reset button - clears sequence, highlights, layers, and camera
  if (treeResetBtn) {
    treeResetBtn.addEventListener("click", async () => {
      try {
        if (installSequenceActive) {
          pauseInstallSequence();
          await exitInstallSequence();
        }

        await clearPanelSelection();
        bimsfChecked.clear();
        bimsfNeighborFocusKey = null;
        bimsfConnectorFocusKeys.clear();
        lastFragmentHighlight = [];
        try {
          syncBimsfCheckboxUi();
        } catch {
          /* ignore */
        }

        // Reset all highlights and visibility for all models
        for (const [_, model] of models.entries()) {
          await model.resetHighlight(undefined);
          await model.setVisible(undefined, true);
        }
        // Restore Revit system colours after clearing selection highlights
        try {
          await reapplyRevitColors();
        } catch (e) {
          console.warn('reapplyRevitColors after reset:', e);
        }
        hideLayerState = {
          sheathing: false,
          walls: false,
          floors: false,
          acp: false,
          doorsWindows: false,
        };
        hideLayerIds.sheathing = null;
        hideLayerIds.walls = null;
        hideLayerIds.floors = null;
        hideLayerIds.acp = null;
        hideLayerIds.doorsWindows = null;
        updateHideLayersButtonUi();
        try {
          window.dispatchEvent(new CustomEvent('uniqube-hide-layers-reset'));
        } catch { /* ignore */ }

        // Restore all discipline models (MEP / STR / ARCH)
        disciplineVisible.mep = true;
        disciplineVisible.structure = true;
        disciplineVisible.architecture = true;
        for (const [id] of models.entries()) {
          const model = models.get(id);
          if (model?.object) model.object.visible = true;
        }
        updateDisciplineButtonsUi();

        const fitted = await fitCameraToLoadedModels(2);
        if (!fitted) {
          world.camera.controls.setLookAt(50, 30, 50, 0, 0, 0, true);
        }

        if (document.body.classList.contains('mode-2d')) {
          try {
            await views2d?.close3DMode();
          } catch (e) {
            console.warn('close 2D on reset:', e);
          }
          document.body.classList.remove('mode-2d');
        }

        await fragments.update(true);

        try {
          window.dispatchEvent(new CustomEvent('uniqube-view-reset'));
        } catch {
          /* ignore */
        }

        console.log("View reset successfully");
      } catch (error) {
        console.error("Error resetting view:", error);
      }
    });
  }

  // Info panel close button
  const infoCloseBtn = document.getElementById("info-close-btn");
  if (infoCloseBtn) {
    infoCloseBtn.addEventListener("click", () => {
      const infoPanel = document.getElementById("infoPanel");
      if (infoPanel) {
        infoPanel.classList.add("panel-hidden");
      }
    });
  }

  // Update object count in status bar
  const updateObjectCount = () => {
    const objectCountEl = document.getElementById('objectCount');
    if (objectCountEl) {
      objectCountEl.textContent = `${models.size} models loaded`;
    }
  };
  updateObjectCount();

  /* MD
    Note: Old single-model UI components (raycasting, panels, etc.) have been removed
    as we now support multiple models through the tree interface.
  */

  /* MD
    ### ⏱️ Measuring the performance
    Performance monitoring disabled
  */

  console.log("=== Fragment Viewer Ready ===");
  console.log("Model loaded successfully! Click elements to explore their data.");

  /* MD
    ### 📊 Status Management System
    Display custom statuses from database (read-only)
  */

  interface DatabaseStatus {
    id: string;
    projectId: number;
    name: string;
    icon: string;
    color: string;
    description?: string;
    order: number;
    panelCount?: number;
    createdAt: string;
    updatedAt: string;
    panelStatuses?: Array<{ panel?: { id: string; name: string; tag?: string; status?: string; objectType?: string } }>;
  }

  let elementStatuses: DatabaseStatus[] = [];

  // Fetch statuses from database
  const fetchStatusesFromDatabase = async (projectId: string): Promise<void> => {
    try {
      console.log(`Fetching statuses for project ${projectId}...`);

      // Get authentication token
      const token = localStorage.getItem('auth_token');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const response = await fetch(`${API_BASE_URL}/status-management/${projectId}`, {
        method: 'GET',
        headers: headers,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      elementStatuses = data.statuses || [];
      console.log(`Loaded ${elementStatuses.length} statuses from database`);

      // Render the status list after fetching
      renderStatusList();
    } catch (error) {
      console.error("Error fetching statuses from database:", error);
      elementStatuses = [];
      renderStatusList();
    }
  };

  // Map icon names to Lucide icons (deprecated - use getIconComponent instead)
  // Kept for backward compatibility with renderStatusList
  const getIconClass = (iconName: string): string => {
    // Use the same Lucide icon mapping as getIconComponent
    return getIconComponent(iconName);
  };


  // Render status list (read-only)
  const renderStatusList = () => {
    const statusListContent = document.getElementById("statusListContent");
    if (!statusListContent) return;

    if (elementStatuses.length === 0) {
      statusListContent.innerHTML = `
      <div class="empty-state">
        <i data-lucide="tags" style="font-size: 48px; margin-bottom: 16px; opacity: 0.3; width: 48px; height: 48px;"></i>
        <p>No statuses found</p>
        <p style="font-size: 13px; margin-top: 8px;">Statuses are managed from the Project Dashboard</p>
      </div>
    `;
      setTimeout(() => initializeLucideIcons(), 50);
      return;
    }

    statusListContent.innerHTML = "";
    elementStatuses.forEach((status, index) => {
      const statusItem = document.createElement("div");
      statusItem.className = "status-item";
      statusItem.style.borderLeftColor = status.color;
      statusItem.dataset.statusId = status.id;

      const iconClass = getIconClass(status.icon);
      const panels = collapseMembersToPanels(
        status.panelStatuses?.map((ps: any) => ps.panel).filter(Boolean) || []
      );
      const panelCount = panels.length;

      statusItem.innerHTML = `
      <div class="status-item-header">
        <div style="display: flex; align-items: center; gap: 8px; flex: 1; cursor: pointer;" class="status-header-main">
          <i class="fas fa-chevron-right status-chevron" style="font-size: 12px; transition: transform 0.2s; color: var(--slate-400);"></i>
          <i data-lucide="${iconClass}" class="status-item-icon" style="color: ${status.color}; width: 20px; height: 20px;"></i>
          <span class="status-item-name">${status.name}</span>
        </div>
        <div style="display: flex; align-items: center; gap: 8px;">
          <button class="status-highlight-btn" title="Highlight all panels with this status" style="background: none; border: none; cursor: pointer; padding: 6px 8px; border-radius: 4px; display: flex; align-items: center; justify-content: center; transition: all 0.2s;">
            <i class="fas fa-eye" style="font-size: 14px; color: ${status.color};"></i>
          </button>
          <span class="status-item-count" style="font-size: 11px; color: var(--slate-500);">${panelCount} panel${panelCount !== 1 ? 's' : ''}</span>
        </div>
      </div>
      <div class="status-panels-container" style="display: none; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--slate-200);">
        <div class="status-panels-grid">
          ${panels.length > 0 ? panels.map(panel => `
            <div class="status-panel-item" data-panel-id="${panel.id}">
              <i class="fas fa-cube" style="font-size: 14px; color: ${status.color};"></i>
              <div class="panel-item-info">
                <div class="panel-item-name">${panel.name}</div>
                ${panel.tag && panel.tag !== panel.name ? `<div class="panel-item-tag">${panel.tag}</div>` : ''}
              </div>
            </div>
          `).join('') : '<div class="empty-state" style="grid-column: 1 / -1; padding: 20px;"><p style="font-size: 13px; color: var(--slate-500);">No panels with this status</p></div>'}
        </div>
      </div>
    `;

      // Add click handler to toggle expansion (only on the main header, not the highlight button)
      const headerMain = statusItem.querySelector(".status-header-main");
      const panelsContainer = statusItem.querySelector(".status-panels-container") as HTMLElement | null;
      const chevron = statusItem.querySelector(".status-chevron") as HTMLElement | null;

      if (headerMain && panelsContainer && chevron) {
        headerMain.addEventListener("click", (e) => {
          e.stopPropagation();
          const isExpanded = panelsContainer.style.display !== "none";

          if (isExpanded) {
            panelsContainer.style.display = "none";
            chevron.style.transform = "rotate(0deg)";
          } else {
            panelsContainer.style.display = "block";
            chevron.style.transform = "rotate(90deg)";
          }
        });
      }

      statusItem.querySelectorAll(".status-panel-item").forEach((el) => {
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          const mark = el.querySelector(".panel-item-name")?.textContent?.trim() || "";
          const key = mark.replace(/^\*/, "").toLowerCase();
          if (key && bimsfIndex.has(key)) {
            selectBimsfPanelAllDisciplines(key, true);
          }
        });
      });

      // Add click handler for highlight button to highlight all status panels (original behavior)
      const highlightBtn = statusItem.querySelector(".status-highlight-btn");
      if (highlightBtn) {
        highlightBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          highlightStatusPanels(status);
        });

        // Hover effect for highlight button
        highlightBtn.addEventListener("mouseenter", () => {
          (highlightBtn as HTMLElement).style.background = "var(--slate-100)";
        });
        highlightBtn.addEventListener("mouseleave", () => {
          (highlightBtn as HTMLElement).style.background = "none";
        });
      }

      statusListContent.appendChild(statusItem);
    });

    // Initialize Lucide icons after rendering
    setTimeout(() => initializeLucideIcons(), 100);
  };

  // Status management - Read only, editing done in dashboard

  // Status panel toggle
  const statusPanel = document.getElementById("statusPanel");
  const statusToggleBtn = document.getElementById("status-toggle-btn");
  const statusCloseBtn = document.getElementById("status-close-btn");
  const infoPanel = document.getElementById("infoPanel");

  if (statusToggleBtn && statusPanel) {
    statusToggleBtn.addEventListener("click", () => {
      const isHidden = statusPanel.classList.contains("panel-hidden");

      // Hide other panels when showing status panel
      if (isHidden) {
        if (infoPanel) {
          infoPanel.classList.add("panel-hidden");
        }
        const groupsPanel = document.getElementById("groupsPanel");
        if (groupsPanel) {
          groupsPanel.classList.add("panel-hidden");
        }
      }

      statusPanel.classList.toggle("panel-hidden");
    });
  }

  if (statusCloseBtn && statusPanel) {
    statusCloseBtn.addEventListener("click", () => {
      statusPanel.classList.add("panel-hidden");
    });
  }

  // Hide "Add New Status" button (statuses are managed in dashboard)
  const addStatusBtn = document.getElementById("add-status-btn");
  if (addStatusBtn) {
    addStatusBtn.style.display = "none";
  }

  /* MD
    ### 👥 Groups Management System
    Display groups from database (read-only)
  */

  // API Configuration moved to top of file (line 8)

  interface DatabaseGroup {
    id: string;
    projectId: number;
    name: string;
    description?: string;
    status: string;
    type: string;
    color?: string;
    elementIds?: string[];
    metadata?: {
      type?: string;
      panelCount?: number;
    };
    panels?: Array<{
      id: string;
      name: string;
      tag?: string;
      status: string;
    }>;
    panelGroups?: Array<{
      id: string;
      panelId: string;
      groupId: string;
      assignedAt: string;
      assignedBy?: string | null;
      panel: {
        id: string;
        name: string;
        tag?: string;
        objectType: string;
      };
    }>;
    _count?: {
      panels?: number;
      panelGroups?: number;
    };
    createdAt: string;
    updatedAt: string;
  }

  let groups: DatabaseGroup[] = [];

  // Fetch groups from database
  const fetchGroupsFromDatabase = async (projectId: string): Promise<void> => {
    try {
      console.log(`Fetching groups for project ${projectId}...`);

      // Get authentication token
      const token = localStorage.getItem('auth_token');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const response = await fetch(`${API_BASE_URL}/groups/${projectId}`, {
        method: 'GET',
        headers: headers,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      groups = data.groups || [];
      console.log(`Loaded ${groups.length} groups from database`);

      // Render the groups list after fetching
      renderGroupsList();
    } catch (error) {
      console.error("Error fetching groups from database:", error);
      groups = [];
      renderGroupsList();
    }
  };

  // Collect all storey children from all models
  const collectAllStoreyChildren = (): { storeyName: string; children: TreeNodeData[] }[] => {
    const storeyChildren: { storeyName: string; children: TreeNodeData[] }[] = [];

    // Iterate through all models in the tree
    for (const [modelName, model] of models.entries()) {
      // Find all storey nodes in the tree
      const treeContainer = document.getElementById("tree-container");
      if (!treeContainer) continue;

      const modelNodes = treeContainer.querySelectorAll(".model-node");
      modelNodes.forEach((modelNode) => {
        const modelNameEl = modelNode.querySelector(".tree-label");
        if (modelNameEl?.textContent?.includes(modelName)) {
          const storeyContainers = modelNode.parentElement?.querySelectorAll(".tree-node-container");
          storeyContainers?.forEach((container) => {
            const storeyNode = container.querySelector(".tree-node");
            const storeyLabel = storeyNode?.querySelector(".tree-label");
            const storeyName = storeyLabel?.textContent?.trim() || "Unknown Storey";

            // Get children from this storey
            const childrenGrid = container.querySelector(".tree-children-grid");
            if (childrenGrid) {
              const childItems = childrenGrid.querySelectorAll(".tree-child-item");
              const children: TreeNodeData[] = [];

              childItems.forEach((item) => {
                const localId = parseInt(item.getAttribute("data-local-id") || "0");
                const name = item.textContent?.trim() || "";
                if (localId && name) {
                  children.push({
                    localId,
                    name,
                    category: "",
                    children: [],
                  });
                }
              });

              if (children.length > 0) {
                storeyChildren.push({ storeyName, children });
              }
            }
          });
        }
      });
    }

    return storeyChildren;
  };

  // Render groups list (read-only)
  const renderGroupsList = () => {
    const groupsListContent = document.getElementById("groupsListContent");
    if (!groupsListContent) return;

    if (groups.length === 0) {
      groupsListContent.innerHTML = `
      <div class="empty-state">
        <i class="fas fa-layer-group" style="font-size: 48px; margin-bottom: 16px; opacity: 0.3;"></i>
        <p>No groups found</p>
        <p style="font-size: 13px; margin-top: 8px;">Groups are managed from the Project Dashboard</p>
      </div>
    `;
      return;
    }

    groupsListContent.innerHTML = "";
    groups.forEach((group, index) => {
      const groupItem = document.createElement("div");
      groupItem.className = "group-item";
      groupItem.style.borderLeftColor = group.color || '#0047AB';
      groupItem.dataset.groupId = group.id;

      const rawPanels = (group.panelGroups?.map(pg => pg.panel) || group.panels || []).map((panel) => ({
        id: panel.id,
        name: panel.name,
        tag: panel.tag,
        status: 'status' in panel && panel.status ? String(panel.status) : '',
      }));
      const panels = collapseMembersToPanels(rawPanels);
      const panelCount = panels.length;

      groupItem.innerHTML = `
      <div class="group-item-header">
        <div style="display: flex; align-items: center; gap: 8px; flex: 1; cursor: pointer;" class="group-header-main">
          <i class="fas fa-chevron-right group-chevron" style="font-size: 12px; transition: transform 0.2s; color: var(--slate-400);"></i>
          <i data-lucide="grid-3x3" class="group-item-icon" style="color: ${group.color || '#0047AB'}; width: 20px; height: 20px;"></i>
          <span class="group-item-name">${group.name}</span>
        </div>
        <div style="display: flex; align-items: center; gap: 8px;">
          <button class="group-highlight-btn" title="Highlight all panels in group" style="background: none; border: none; cursor: pointer; padding: 6px 8px; border-radius: 4px; display: flex; align-items: center; justify-content: center; transition: all 0.2s;">
            <i class="fas fa-eye" style="font-size: 14px; color: ${group.color || '#0047AB'};"></i>
          </button>
          <span class="group-item-count" style="font-size: 11px; color: var(--slate-500);">${panelCount} panel${panelCount !== 1 ? 's' : ''}</span>
        </div>
      </div>
      <div class="group-panels-container" style="display: none; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--slate-200);">
        <div class="group-panels-grid">
          ${panels.length > 0 ? panels.map(panel => `
            <div class="group-panel-item" data-panel-id="${panel.id}">
              <i class="fas fa-cube" style="font-size: 14px; color: ${group.color || '#0047AB'};"></i>
              <div class="panel-item-info">
                <div class="panel-item-name">${panel.name}</div>
                ${panel.tag && panel.tag !== panel.name ? `<div class="panel-item-tag">${panel.tag}</div>` : ''}
              </div>
            </div>
          `).join('') : '<div class="empty-state" style="grid-column: 1 / -1; padding: 20px;"><p style="font-size: 13px; color: var(--slate-500);">No panels in this group</p></div>'}
        </div>
      </div>
    `;

      // Add click handler to toggle expansion (only on the main header, not the highlight button)
      const headerMain = groupItem.querySelector(".group-header-main");
      const panelsContainer = groupItem.querySelector(".group-panels-container") as HTMLElement | null;
      const chevron = groupItem.querySelector(".group-chevron") as HTMLElement | null;

      if (headerMain && panelsContainer && chevron) {
        headerMain.addEventListener("click", (e) => {
          e.stopPropagation();
          const isExpanded = panelsContainer.style.display !== "none";

          if (isExpanded) {
            panelsContainer.style.display = "none";
            chevron.style.transform = "rotate(0deg)";
          } else {
            panelsContainer.style.display = "block";
            chevron.style.transform = "rotate(90deg)";
          }
        });
      }

      groupItem.querySelectorAll(".group-panel-item").forEach((el) => {
        el.addEventListener("click", (e) => {
          e.stopPropagation();
          const mark = el.querySelector(".panel-item-name")?.textContent?.trim() || "";
          const key = mark.replace(/^\*/, "").toLowerCase();
          if (key && bimsfIndex.has(key)) {
            selectBimsfPanelAllDisciplines(key, true);
          }
        });
      });

      // Add click handler for highlight button to highlight all group panels (original behavior)
      const highlightBtn = groupItem.querySelector(".group-highlight-btn");
      if (highlightBtn) {
        highlightBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          highlightGroupPanels(group);
        });

        // Hover effect for highlight button
        highlightBtn.addEventListener("mouseenter", () => {
          (highlightBtn as HTMLElement).style.background = "var(--slate-100)";
        });
        highlightBtn.addEventListener("mouseleave", () => {
          (highlightBtn as HTMLElement).style.background = "none";
        });
      }


      groupsListContent.appendChild(groupItem);
    });

    // Initialize Lucide icons after rendering
    setTimeout(() => initializeLucideIcons(), 100);
  };

  // Highlight panels in a group and make others transparent
  // Helper: Resolve GlobalIds to LocalIds
  const resolveGlobalIdsToLocalIds = async (model: FRAGS.FragmentsModel, globalIds: string[]): Promise<number[]> => {
    const resolvedIds: number[] = [];
    if (!globalIds || globalIds.length === 0) return resolvedIds;

    try {
      // Optimization: Check if we have a cached map
      const cacheKey = (model as any).modelId || 'default';
      if (!(model as any)._globalIdMap) {
        console.log(`⚙️ Building GlobalId map for model ${cacheKey}...`);
        (model as any)._globalIdMap = new Map<string, number>();

        const properties = (model as { properties?: Record<string, { GlobalId?: { value?: string } }> }).properties;
        if (properties) {
          for (const expressID in properties) {
            const props = properties[expressID];
            if (props.GlobalId && props.GlobalId.value) {
              (model as any)._globalIdMap.set(props.GlobalId.value, parseInt(expressID));
            }
          }
        }
        console.log(`✅ Built GlobalId map with ${(model as any)._globalIdMap.size} entries`);
      }

      const map = (model as any)._globalIdMap;
      if (map) {
        for (const gid of globalIds) {
          if (map.has(gid)) {
            resolvedIds.push(map.get(gid));
          }
        }
      }

    } catch (e) {
      console.warn("Error resolving GlobalIds:", e);
    }

    return resolvedIds;
  };

  const collectBimsfKeysFromDbPanels = (panels: any[]): string[] => {
    const keys = new Set<string>();
    for (const panel of panels || []) {
      const mark = extractPanelMark(panel);
      if (!mark) continue;
      const key = mark.replace(/^\*/, "").trim().toLowerCase();
      if (bimsfIndex.has(key)) keys.add(key);
    }
    return [...keys];
  };

  const highlightBimsfPanelKeys = async (keys: string[]) => {
    if (!keys.length) return false;
    bimsfChecked.clear();
    bimsfNeighborFocusKey = null;
    bimsfConnectorFocusKeys.clear();
    for (const key of keys) {
      const discs = getDisciplinesForPanel(key);
      if (discs.size) bimsfChecked.set(key, discs);
    }
    if (!bimsfChecked.size) return false;
    await applyBimsfCheckedSelection(true);
    return true;
  };

  // Highlight panels in a group and make others transparent
  const highlightGroupPanels = async (group: DatabaseGroup) => {
    try {
      console.log(`Highlighting panels for group: ${group.name}`);
      const rawGroupPanels =
        group.panelGroups?.map((pg) => pg.panel).filter(Boolean) || group.panels || [];
      if (await highlightBimsfPanelKeys(collectBimsfKeysFromDbPanels(rawGroupPanels))) {
        return;
      }

      // Get panel element IDs from the group (using elementId as the unique identifier)
      const panelElementIds: string[] = []; // These are likely LocalIds (ifcElementId)
      const panelGlobalIds: string[] = [];  // These are GlobalIds
      const panelTags: string[] = [];       // Fallback tags

      // Helper to process a panel
      const processPanel = (panel: any) => {
        let foundId = false;

        // Priority 1: Use metadata.ifcElementId (LocalId)
        if (panel.metadata?.ifcElementId) {
          panelElementIds.push(panel.metadata.ifcElementId);
          foundId = true;
        }

        // Priority 2: Use element.globalId (GlobalId)
        if (panel.element && panel.element.globalId) {
          panelGlobalIds.push(panel.element.globalId);
          if (!foundId) foundId = true; // We have at least a GlobalId
        }

        // Priority 3: Use elementId field (Could be either, but usually LocalId if numeric)
        if (!foundId && panel.elementId) {
          // Check if it looks like a number
          if (/^\d+$/.test(panel.elementId)) {
            panelElementIds.push(panel.elementId);
          } else {
            // Assume GlobalId if not numeric
            panelGlobalIds.push(panel.elementId);
          }
          foundId = true;
        }

        // Fallback: Tag
        if (panel.tag) {
          panelTags.push(panel.tag.trim());
        }
      };

      // First try panelGroups (new structure)
      if (group.panelGroups && group.panelGroups.length > 0) {
        group.panelGroups.forEach(pg => {
          if (pg.panel) processPanel(pg.panel);
        });
      }
      // Fallback to panels (old structure)
      else if (group.panels && group.panels.length > 0) {
        group.panels.forEach(panel => processPanel(panel));
      }

      // Collect all resolved local IDs
      const localIds: number[] = [];

      // 1. Process explicit Local IDs
      panelElementIds.forEach(elementId => {
        const numericId = parseInt(elementId);
        if (!isNaN(numericId)) {
          localIds.push(numericId);
        }
      });

      // 2. Resolve Global IDs if we have any
      if (panelGlobalIds.length > 0) {
        console.log(`🔍 Attempting to resolve ${panelGlobalIds.length} GlobalIds...`);
        for (const [_, model] of models.entries()) {
          const resolved = await resolveGlobalIdsToLocalIds(model, panelGlobalIds);
          if (resolved.length > 0) {
            console.log(`✅ Resolved ${resolved.length} GlobalIds in model`);
            localIds.push(...resolved);
          }
        }
      }

      // 3. Fallback to Tags if no IDs found
      if (localIds.length === 0 && panelTags.length > 0) {
        console.log("No element IDs resolved, falling back to panel tags");
        return highlightGroupPanelsByTag(group);
      }

      if (localIds.length === 0) {
        console.warn("❌ No panels found to highlight (no valid IDs or tags)");
        return;
      }

      console.log(`Converted to ${localIds.length} local IDs for highlighting:`, localIds);

      // Reset all highlights first
      const highlightPromises = [];
      for (const [_, m] of models.entries()) {
        highlightPromises.push(m.resetHighlight(undefined));
      }
      await Promise.all(highlightPromises);
      highlightPromises.length = 0;

      // Make all elements semi-transparent (ghost mode) - same as tree structure
      for (const [_, m] of models.entries()) {
        highlightPromises.push(
          m.highlight(undefined, {
            color: new THREE.Color(0xcccccc),
            opacity: 0.2,
            transparent: true,
            renderedFaces: FRAGS.RenderedFaces.TWO,
          })
        );
      }
      await Promise.all(highlightPromises);

      // Highlight the group's panels with parent-child relationships
      for (const [_, model] of models.entries()) {
        try {
          // Collect all IDs including parent-child relationships
          let allIdsToHighlight: number[] = [];

          try {
            const spatialStructure = await model.getSpatialStructure();

            if (spatialStructure) {
              // For each panel ID, collect parent + children
              for (const localId of localIds) {
                // Check if this localId belongs to this model
                // (Optimization: we could check model.ids, but getBoxes check inside highlight might be enough)
                // However, collectParentAndChildIds assumes the ID exists in the structure.

                const relatedIds = collectParentAndChildIds(spatialStructure, localId);
                if (relatedIds.length > 0) {
                  allIdsToHighlight.push(...relatedIds);
                } else {
                  // If not found in structure, it might not be in this model, or just isolated.
                  // We'll add it anyway, highlight will ignore if invalid.
                  allIdsToHighlight.push(localId);
                }
              }

              // Remove duplicates
              allIdsToHighlight = [...new Set(allIdsToHighlight)];
            } else {
              allIdsToHighlight = localIds;
            }
          } catch (structureError) {
            console.log(`⚠️ Could not get spatial structure, using original IDs`);
            allIdsToHighlight = localIds;
          }

          if (allIdsToHighlight.length > 0) {
            // Use group's color if available, otherwise default to blue
            const groupColor = new THREE.Color(group.color || '#0047AB');
            await model.highlight(allIdsToHighlight, {
              color: groupColor,
              opacity: 1,
              transparent: false,
              renderedFaces: FRAGS.RenderedFaces.TWO,
            });
            console.log(`Highlighted ${allIdsToHighlight.length} elements in model`);
          }
        } catch (error) {
          console.warn("Could not highlight panels in this model:", error);
        }
      }

      await focusCameraOnLocalIds([...new Set(localIds)], { closer: 0.9 });

      // Update fragments (same as tree structure)
      await fragments.update(true);

      console.log("Group panels highlighted successfully");
    } catch (error) {
      console.error("Error highlighting group panels:", error);
    }
  };

  // Highlight panels in a status and make others transparent
  const highlightStatusPanels = async (status: any) => {
    try {
      console.log(`Highlighting panels for status: ${status.name}`);
      const rawPanels = status.panelStatuses?.map((ps: any) => ps.panel).filter(Boolean) || [];
      if (await highlightBimsfPanelKeys(collectBimsfKeysFromDbPanels(rawPanels))) {
        return;
      }

      // Get panel element IDs from the status (using elementId as the unique identifier)
      const panelElementIds: string[] = []; // LocalIds
      const panelGlobalIds: string[] = [];  // GlobalIds
      const panelTags: string[] = [];       // Tags

      // Extract panel data from panelStatuses
      if (status.panelStatuses && status.panelStatuses.length > 0) {
        status.panelStatuses.forEach((ps: any) => {
          if (ps.panel) {
            let foundId = false;

            // Priority 1: Use metadata.ifcElementId (LocalId)
            if (ps.panel.metadata?.ifcElementId) {
              panelElementIds.push(ps.panel.metadata.ifcElementId);
              foundId = true;
            }
            // Priority 2: Use element.globalId (GlobalId)
            if (ps.panel.element && ps.panel.element.globalId) {
              panelGlobalIds.push(ps.panel.element.globalId);
              if (!foundId) foundId = true;
            }
            // Priority 3: Use elementId field
            if (!foundId && ps.panel.elementId) {
              if (/^\d+$/.test(ps.panel.elementId)) {
                panelElementIds.push(ps.panel.elementId);
              } else {
                panelGlobalIds.push(ps.panel.elementId);
              }
              foundId = true;
            }

            // Fallback: Tag
            if (ps.panel.tag) {
              panelTags.push(ps.panel.tag.trim());
            }
          }
        });
      }

      // Collect all resolved local IDs
      const localIds: number[] = [];

      // 1. Process explicit Local IDs
      panelElementIds.forEach(elementId => {
        const numericId = parseInt(elementId);
        if (!isNaN(numericId)) {
          localIds.push(numericId);
        }
      });

      // 2. Resolve Global IDs
      if (panelGlobalIds.length > 0) {
        console.log(`🔍 Attempting to resolve ${panelGlobalIds.length} GlobalIds...`);
        for (const [_, model] of models.entries()) {
          const resolved = await resolveGlobalIdsToLocalIds(model, panelGlobalIds);
          if (resolved.length > 0) {
            console.log(`✅ Resolved ${resolved.length} GlobalIds in model`);
            localIds.push(...resolved);
          }
        }
      }

      // 3. Fallback to Tags
      if (localIds.length === 0 && panelTags.length > 0) {
        console.log("No element IDs resolved, falling back to panel tags");
        return highlightStatusPanelsByTag(status);
      }

      if (localIds.length === 0) {
        console.warn("❌ No panels found to highlight (no valid IDs or tags)");
        return;
      }

      console.log(`Converted to ${localIds.length} local IDs for highlighting:`, localIds);

      // Reset all highlights first
      const highlightPromises = [];
      for (const [_, m] of models.entries()) {
        highlightPromises.push(m.resetHighlight(undefined));
      }
      await Promise.all(highlightPromises);
      highlightPromises.length = 0;

      // Make all elements semi-transparent (ghost mode) - same as tree structure
      for (const [_, m] of models.entries()) {
        highlightPromises.push(
          m.highlight(undefined, {
            color: new THREE.Color(0xcccccc),
            opacity: 0.2,
            transparent: true,
            renderedFaces: FRAGS.RenderedFaces.TWO,
          })
        );
      }
      await Promise.all(highlightPromises);

      // Highlight the status's panels with parent-child relationships
      const statusColor = new THREE.Color(status.color || '#3b82f6');
      for (const [_, model] of models.entries()) {
        try {
          // Collect all IDs including parent-child relationships
          let allIdsToHighlight: number[] = [];

          try {
            const spatialStructure = await model.getSpatialStructure();

            if (spatialStructure) {
              // For each panel ID, collect parent + children
              for (const localId of localIds) {
                const relatedIds = collectParentAndChildIds(spatialStructure, localId);
                if (relatedIds.length > 0) {
                  allIdsToHighlight.push(...relatedIds);
                } else {
                  allIdsToHighlight.push(localId);
                }
              }

              // Remove duplicates
              allIdsToHighlight = [...new Set(allIdsToHighlight)];
            } else {
              allIdsToHighlight = localIds;
            }
          } catch (structureError) {
            console.log(`⚠️ Could not get spatial structure, using original IDs`);
            allIdsToHighlight = localIds;
          }

          if (allIdsToHighlight.length > 0) {
            await model.highlight(allIdsToHighlight, {
              color: statusColor,
              opacity: 1,
              transparent: false,
              renderedFaces: FRAGS.RenderedFaces.TWO,
            });
            console.log(`Highlighted ${allIdsToHighlight.length} elements in model`);
          }
        } catch (error) {
          console.warn("Could not highlight panels in this model:", error);
        }
      }

      await focusCameraOnLocalIds([...new Set(localIds)], { closer: 0.9 });
      await fragments.update(true);

      console.log("Status panels highlighted successfully");
    } catch (error) {
      console.error("Error highlighting status panels:", error);
    }
  };

  // Fallback function: Highlight status panels by tag name (legacy method)
  const highlightStatusPanelsByTag = async (status: any) => {
    try {
      console.log(`Highlighting panels by tag for status: ${status.name}`);

      const panelTags: string[] = [];

      if (status.panelStatuses && status.panelStatuses.length > 0) {
        status.panelStatuses.forEach((ps: any) => {
          if (ps.panel && ps.panel.tag) {
            panelTags.push(ps.panel.tag.trim());
          }
        });
      }

      if (panelTags.length === 0) {
        console.log("No panel tags found in this status");
        return;
      }

      console.log(`Found ${panelTags.length} panel tags:`, panelTags);

      const localIds: number[] = [];
      const treeContainer = document.getElementById("tree-container");

      if (treeContainer) {
        const allTreeNodes = treeContainer.querySelectorAll(".tree-node");
        allTreeNodes.forEach((node) => {
          const label = node.querySelector(".tree-label");
          if (label) {
            const nodeName = label.textContent?.trim() || "";
            if (panelTags.some(tag => nodeName === tag || nodeName.includes(tag))) {
              const localIdStr = (node as HTMLElement).dataset.localId;
              if (localIdStr) {
                const localId = parseInt(localIdStr);
                if (!isNaN(localId)) {
                  localIds.push(localId);
                }
              }
            }
          }
        });
      }

      if (localIds.length === 0) {
        console.log("Could not find any matching elements by tag");
        return;
      }

      console.log(`Found ${localIds.length} matching elements by tag`);

      // Reset and highlight
      const highlightPromises = [];
      for (const [_, m] of models.entries()) {
        highlightPromises.push(m.resetHighlight(undefined));
      }
      await Promise.all(highlightPromises);
      highlightPromises.length = 0;

      for (const [_, m] of models.entries()) {
        highlightPromises.push(
          m.highlight(undefined, {
            color: new THREE.Color(0xcccccc),
            opacity: 0.2,
            transparent: true,
            renderedFaces: FRAGS.RenderedFaces.TWO,
          })
        );
      }
      await Promise.all(highlightPromises);

      const statusColor = new THREE.Color(status.color || '#3b82f6');
      for (const [_, model] of models.entries()) {
        try {
          await model.highlight(localIds, {
            color: statusColor,
            opacity: 1,
            transparent: false,
            renderedFaces: FRAGS.RenderedFaces.TWO,
          });
        } catch (error) {
          console.warn("Could not highlight panels in this model:", error);
        }
      }

      console.log("Status panels highlighted by tag successfully");
    } catch (error) {
      console.error("Error highlighting status panels by tag:", error);
    }
  };

  // Fallback function: Highlight panels by tag name (legacy method)
  const highlightGroupPanelsByTag = async (group: DatabaseGroup) => {
    try {
      console.log(`Highlighting panels by tag for group: ${group.name}`);

      // Get panel tags from the group
      const panelTags: string[] = [];

      if (group.panelGroups && group.panelGroups.length > 0) {
        group.panelGroups.forEach(pg => {
          if (pg.panel && pg.panel.tag) {
            panelTags.push(pg.panel.tag.trim());
          }
        });
      }
      else if (group.panels && group.panels.length > 0) {
        group.panels.forEach(panel => {
          if (panel.tag) {
            panelTags.push(panel.tag.trim());
          }
        });
      }

      if (panelTags.length === 0) {
        console.log("No panel tags found in this group");
        return;
      }

      console.log(`Found ${panelTags.length} panel tags:`, panelTags);

      // Find all tree nodes that match the panel tags
      const localIds: number[] = [];
      const treeContainer = document.getElementById("tree-container");

      if (treeContainer) {
        const allTreeNodes = treeContainer.querySelectorAll(".tree-node");
        allTreeNodes.forEach((node) => {
          const label = node.querySelector(".tree-label");
          if (label) {
            const nodeName = label.textContent?.trim() || "";
            if (panelTags.some(tag => nodeName === tag || nodeName.includes(tag))) {
              const localIdStr = (node as HTMLElement).dataset.localId;
              if (localIdStr) {
                const localId = parseInt(localIdStr);
                if (!isNaN(localId)) {
                  localIds.push(localId);
                }
              }
            }
          }
        });
      }

      if (localIds.length === 0) {
        console.log("Could not find any matching elements by tag");
        return;
      }

      console.log(`Found ${localIds.length} matching elements by tag`);

      // Reset all highlights first
      const highlightPromises = [];
      for (const [_, m] of models.entries()) {
        highlightPromises.push(m.resetHighlight(undefined));
      }
      await Promise.all(highlightPromises);
      highlightPromises.length = 0;

      // Make all elements semi-transparent
      for (const [_, m] of models.entries()) {
        highlightPromises.push(
          m.highlight(undefined, {
            color: new THREE.Color(0xcccccc),
            opacity: 0.2,
            transparent: true,
            renderedFaces: FRAGS.RenderedFaces.TWO,
          })
        );
      }
      await Promise.all(highlightPromises);

      // Highlight the group's panels with group color
      const groupColor = new THREE.Color(group.color || '#0047AB');
      for (const [_, model] of models.entries()) {
        try {
          await model.highlight(localIds, {
            color: groupColor,
            opacity: 1,
            transparent: false,
            renderedFaces: FRAGS.RenderedFaces.TWO,
          });
        } catch (error) {
          console.warn("Could not highlight panels in this model:", error);
        }
      }

      console.log("Group panels highlighted by tag successfully");
    } catch (error) {
      console.error("Error highlighting group panels by tag:", error);
    }
  };

  // Get group status display config
  const getGroupStatusDisplay = (status: string) => {
    const configs: Record<string, { label: string; color: string; bgColor: string }> = {
      'PENDING': { label: 'Pending', color: '#6B7280', bgColor: '#F3F4F6' },
      'IN_PROGRESS': { label: 'In Progress', color: '#F59E0B', bgColor: '#FFFBEB' },
      'COMPLETED': { label: 'Completed', color: '#059669', bgColor: '#ECFDF5' },
      'ON_HOLD': { label: 'On Hold', color: '#DC2626', bgColor: '#FEF2F2' }
    };
    return configs[status] || configs['PENDING'];
  };

  // Groups panel management - Read only, editing done in dashboard

  // Groups panel toggle
  const groupsPanel = document.getElementById("groupsPanel");
  const groupsToggleBtn = document.getElementById("groups-toggle-btn");
  const groupsCloseBtn = document.getElementById("groups-close-btn");

  if (groupsToggleBtn && groupsPanel) {
    groupsToggleBtn.addEventListener("click", () => {
      const isHidden = groupsPanel.classList.contains("panel-hidden");

      // Hide other panels when showing groups panel
      if (isHidden) {
        if (infoPanel) infoPanel.classList.add("panel-hidden");
        if (statusPanel) statusPanel.classList.add("panel-hidden");
      }

      groupsPanel.classList.toggle("panel-hidden");
    });
  }

  if (groupsCloseBtn && groupsPanel) {
    groupsCloseBtn.addEventListener("click", () => {
      groupsPanel.classList.add("panel-hidden");
    });
  }

  // Hide "Add New Group" button (groups are managed in dashboard)
  const addGroupBtn = document.getElementById("add-group-btn");
  if (addGroupBtn) {
    addGroupBtn.style.display = "none";
  }

  /* MD
    ### 🔗 Element Connections System
    Connect elements to groups and statuses, stored in localStorage
  */

  interface ElementConnections {
    elementId: number;
    groupIds: string[];
    statusIds: string[];
    activeStatusId?: string;
  }

  interface ElementSubmission {
    id: string;
    elementId: number;
    statusId: string;
    note: string;
    reporter: string;
    timestamp: string;
  }

  // Element connections storage
  const CONNECTIONS_STORAGE_KEY = "bim-element-connections";

  const loadConnections = (): ElementConnections[] => {
    try {
      const stored = localStorage.getItem(CONNECTIONS_STORAGE_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch (error) {
      console.error("Error loading connections:", error);
      return [];
    }
  };

  const saveConnections = (connections: ElementConnections[]): void => {
    try {
      localStorage.setItem(CONNECTIONS_STORAGE_KEY, JSON.stringify(connections));
    } catch (error) {
      console.error("Error saving connections:", error);
    }
  };

  let elementConnections: ElementConnections[] = loadConnections();
  let currentElementId: number | null = null;

  // Get connections for an element
  const getElementConnections = (elementId: number): ElementConnections => {
    let conn = elementConnections.find(c => c.elementId === elementId);
    if (!conn) {
      conn = { elementId, groupIds: [], statusIds: [] };
      elementConnections.push(conn);
    }
    return conn;
  };

  // Update element info panel with groups and status
  const updateElementInfoPanel = async (nodeData: TreeNodeData) => {
    currentElementId = nodeData.localId;
    const connections = getElementConnections(nodeData.localId);

    // Update basic info
    const infoPanel = document.getElementById("infoPanel");
    const groupsList = document.getElementById("element-groups-list");
    const statusList = document.getElementById("element-status-list");

    if (!groupsList || !statusList) return;

    // Open the info panel
    if (infoPanel) {
      infoPanel.classList.add('open');
    }

    // Check if we have panel data from database (new tree structure)
    if ((nodeData as any).panelData) {
      const panelData = (nodeData as any).panelData;
      console.log('📦 Panel data from database:', panelData);
      console.log('📦 Panel groups:', panelData.groups);
      console.log('📦 Panel statuses:', panelData.statuses);

      // Render groups from panel data
      renderElementGroupsFromPanel(panelData, groupsList);

      // Render statuses from panel data
      renderElementStatusFromPanel(panelData, statusList);

      // Active Status dropdown disabled per requirements
    } else {
      console.log('⚠️ No panel data from database, using fallback method');
      // Fallback to old method for IFC tree structure
      renderElementGroups(connections);
      renderElementStatus(connections);
      // Active Status dropdown disabled per requirements
    }

    updateSubmissionCount(nodeData.localId);
  };

  // Render groups from panel data (database tree)
  const renderElementGroupsFromPanel = (panelData: any, groupsList: HTMLElement) => {
    groupsList.innerHTML = "";

    // Add "Assign Group" button at the top
    const assignGroupBtn = document.createElement("button");
    assignGroupBtn.className = "assign-btn";
    assignGroupBtn.style.cssText = `
    width: 100%;
    padding: 8px 12px;
    background: var(--primary);
    color: white;
    border: none;
    border-radius: 6px;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    margin-bottom: 12px;
    transition: all 0.2s;
  `;
    assignGroupBtn.innerHTML = `<i class="fas fa-plus"></i> Assign Group`;
    assignGroupBtn.onmouseover = () => assignGroupBtn.style.background = "var(--primary-dark)";
    assignGroupBtn.onmouseout = () => assignGroupBtn.style.background = "var(--primary)";
    assignGroupBtn.onclick = async () => {
      console.log("Assign group clicked for panel:", panelData.id);
      await showGroupAssignmentModal(panelData);
    };
    groupsList.appendChild(assignGroupBtn);

    const panelGroups = panelData.groups || [];

    if (panelGroups.length === 0) {
      const emptyState = document.createElement("div");
      emptyState.className = "empty-state";
      emptyState.style.cssText = "padding: 20px; text-align: center;";
      emptyState.innerHTML = `
      <i class="fas fa-layer-group" style="font-size: 32px; opacity: 0.3; margin-bottom: 8px;"></i>
      <p style="font-size: 13px; color: var(--slate-500);">Not assigned to any groups</p>
    `;
      groupsList.appendChild(emptyState);
    } else {
      panelGroups.forEach((pg: any) => {
        const group = pg.group;
        const tag = document.createElement("div");
        tag.className = "element-group-tag";
        tag.style.cssText = `
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 12px;
        background: var(--slate-100);
        border: 1px solid var(--slate-200);
        border-radius: 6px;
        margin-bottom: 8px;
      `;
        tag.innerHTML = `
        <div class="element-tag-content" style="display: flex; align-items: center; gap: 8px;">
          <i class="fas fa-layer-group element-tag-icon"></i>
          <span>${group.name}</span>
        </div>
        <button class="remove-btn" style="
          background: transparent;
          border: none;
          color: var(--red-500);
          cursor: pointer;
          padding: 4px 8px;
          border-radius: 4px;
          transition: all 0.2s;
        " title="Remove from group">
          <i class="fas fa-times"></i>
        </button>
      `;

        // Add remove button handler
        const removeBtn = tag.querySelector(".remove-btn");
        if (removeBtn) {
          removeBtn.addEventListener("mouseover", () => {
            (removeBtn as HTMLElement).style.background = "var(--red-100)";
          });
          removeBtn.addEventListener("mouseout", () => {
            (removeBtn as HTMLElement).style.background = "transparent";
          });
          removeBtn.addEventListener("click", async () => {
            console.log("Remove from group:", group.name, "panel:", panelData.id);
            showRemoveConfirmModal(
              'Remove Group from Selected Panels',
              `Remove group "${group.name}" from panel(s)?`,
              async () => await removePanelFromGroup(panelData.id, group.id)
            );
          });
        }

        groupsList.appendChild(tag);
      });
    }
  };

  // Map icon names to Lucide icons for vanilla JS
  // This matches the icon mapping in /utils/iconMapping.ts
  // Database stores icons in kebab-case format, we map them to Lucide PascalCase
  const getIconComponent = (iconName: string): string => {
    if (!iconName) return 'circle';

    // Icon mapping from kebab-case to Lucide names (matching /utils/iconMapping.ts)
    const iconMap: Record<string, string> = {
      'angle-double-down': 'chevrons-down',
      'angle-double-left': 'chevrons-left',
      'angle-double-right': 'chevrons-right',
      'angle-double-up': 'chevrons-up',
      'angle-down': 'chevron-down',
      'angle-left': 'chevron-left',
      'angle-right': 'chevron-right',
      'angle-up': 'chevron-up',
      'bell': 'bell',
      'bookmark': 'bookmark',
      'box': 'box',
      'check': 'check',
      'circle': 'circle',
      'clock': 'clock',
      'code': 'code',
      'exclamation': 'alert-triangle',
      'eye': 'eye',
      'file': 'file',
      'folder': 'folder',
      'forward': 'forward',
      'hashtag': 'hash',
      'info': 'info',
      'lightbulb': 'lightbulb',
      'lock': 'lock',
      'lock-open': 'lock-open',
      'map-marker': 'map-pin',
      'minus': 'minus',
      'pause': 'pause',
      'pen-to-square': 'edit',
      'phone': 'phone',
      'play': 'play',
      'plus': 'plus',
      'reply': 'reply',
      'save': 'save',
      'search': 'search',
      'send': 'send',
      'server': 'server',
      'share-alt': 'share-2',
      'shield': 'shield',
      'shop': 'shopping-bag',
      'sign-in': 'log-in',
      'sign-out': 'log-out',
      'sliders-h': 'sliders-horizontal',
      'sort': 'arrow-up-down',
      'spinner': 'loader',
      'star': 'star',
      'stop-circle': 'stop-circle',
      'stopwatch': 'timer',
      'tag': 'tag',
      'thumbs-down': 'thumbs-down',
      'thumbs-up': 'thumbs-up',
      'thumbtack': 'pin',
      'th-large': 'grid-3x3',
      'ticket': 'ticket',
      'times': 'x',
      'times-circle': 'x-circle',
      'trash': 'trash-2',
      'undo': 'undo',
      'unlock': 'unlock',
      'user': 'user',
      'users': 'users',
      'verified': 'badge-check',
      'warehouse': 'warehouse',
      'maximize': 'maximize',
      'minimize': 'minimize',
      'wrench': 'wrench',
      'package': 'package',
    };

    // Return Lucide icon name (kebab-case for data-lucide attribute)
    return iconMap[iconName.toLowerCase()] || iconName.toLowerCase();
  };

  // Helper to initialize Lucide icons after DOM updates
  const initializeLucideIcons = () => {
    if ((window as any).lucide) {
      (window as any).lucide.createIcons();
    }
  };

  // Render statuses from panel data (database tree)
  const renderElementStatusFromPanel = (panelData: any, statusList: HTMLElement) => {
    statusList.innerHTML = "";

    // Add "Assign Status" button at the top
    const assignStatusBtn = document.createElement("button");
    assignStatusBtn.className = "assign-btn";
    assignStatusBtn.style.cssText = `
    width: 100%;
    padding: 8px 12px;
    background: var(--primary);
    color: white;
    border: none;
    border-radius: 6px;
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    margin-bottom: 12px;
    transition: all 0.2s;
  `;
    assignStatusBtn.innerHTML = `<i class="fas fa-plus"></i> Assign Status`;
    assignStatusBtn.onmouseover = () => assignStatusBtn.style.background = "var(--primary-dark)";
    assignStatusBtn.onmouseout = () => assignStatusBtn.style.background = "var(--primary)";
    assignStatusBtn.onclick = async () => {
      console.log("Assign status clicked for panel:", panelData.id);
      await showStatusAssignmentModal(panelData);
    };
    statusList.appendChild(assignStatusBtn);

    const panelStatuses = panelData.statuses || [];

    if (panelStatuses.length === 0) {
      const emptyState = document.createElement("div");
      emptyState.className = "empty-state";
      emptyState.style.cssText = "padding: 20px; text-align: center;";
      emptyState.innerHTML = `
      <i class="fas fa-circle-notch" style="font-size: 32px; opacity: 0.3; margin-bottom: 8px;"></i>
      <p style="font-size: 13px; color: var(--slate-500);">No status assigned</p>
    `;
      statusList.appendChild(emptyState);
    } else {
      panelStatuses.forEach((ps: any) => {
        const status = ps.status;
        const tag = document.createElement("div");
        tag.className = "element-status-tag";
        tag.style.cssText = `
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 12px;
        background: ${status.color}15;
        border: 1px solid ${status.color}40;
        border-radius: 6px;
        margin-bottom: 8px;
      `;
        const iconClass = getIconComponent(status.icon);
        console.log(`📊 Status: ${status.name}, Icon: ${status.icon}, Lucide: ${iconClass}`);
        tag.innerHTML = `
        <div style="display: flex; align-items: center; gap: 8px; flex: 1;">
          <i data-lucide="${iconClass}" style="color: ${status.color}; width: 16px; height: 16px;"></i>
          <span style="font-weight: 500;">${status.name}</span>
          ${status.description ? `<span style="font-size: 11px; color: var(--slate-500);">${status.description}</span>` : ''}
        </div>
        <button class="remove-btn" style="
          background: transparent;
          border: none;
          color: var(--red-500);
          cursor: pointer;
          padding: 4px 8px;
          border-radius: 4px;
          transition: all 0.2s;
        " title="Remove status">
          <i class="fas fa-times"></i>
        </button>
      `;

        // Add remove button handler
        const removeBtn = tag.querySelector(".remove-btn");
        if (removeBtn) {
          removeBtn.addEventListener("mouseover", () => {
            (removeBtn as HTMLElement).style.background = "var(--red-100)";
          });
          removeBtn.addEventListener("mouseout", () => {
            (removeBtn as HTMLElement).style.background = "transparent";
          });
          removeBtn.addEventListener("click", async () => {
            console.log("Remove status:", status.name, "from panel:", panelData.id);
            showRemoveConfirmModal(
              'Remove Status from Selected Panels',
              `Remove status "${status.name}" from panel(s)?`,
              async () => await removePanelStatus(panelData.id, status.id)
            );
          });
        }

        statusList.appendChild(tag);
      });
    }

    // Initialize Lucide icons after rendering
    setTimeout(() => initializeLucideIcons(), 100);
  };

  // Show remove confirmation modal
  const showRemoveConfirmModal = (title: string, message: string, onConfirm: () => Promise<void>) => {
    const modalContent = `
    <p style="color: var(--slate-500); margin-bottom: 24px; font-size: 15px;">${message}</p>
    <div style="display: flex; gap: 12px; justify-content: flex-end;">
      <button class="modal-cancel" style="
        padding: 10px 24px;
        border: 1px solid var(--slate-200);
        background: var(--panel-bg);
        color: var(--slate-600);
        border-radius: 8px;
        font-size: 14px;
        font-weight: 500;
        cursor: pointer;
        transition: all 0.2s;
      ">✕ Cancel</button>
      <button class="modal-remove" style="
        padding: 10px 24px;
        border: none;
        background: var(--accent);
        color: white;
        border-radius: 8px;
        font-size: 14px;
        font-weight: 500;
        cursor: pointer;
        transition: all 0.2s;
      ">✓ Remove</button>
    </div>
  `;

    const modal = createModal(title, modalContent);
    document.body.appendChild(modal);

    const removeBtn = modal.querySelector('.modal-remove') as HTMLButtonElement;
    const cancelBtn = modal.querySelector('.modal-cancel') as HTMLButtonElement;

    removeBtn.addEventListener('click', async () => {
      modal.remove();
      await onConfirm();
    });

    cancelBtn.addEventListener('click', () => modal.remove());
  };

  // Create modal HTML structure
  const createModal = (title: string, content: string): HTMLElement => {
    const modal = document.createElement('div');
    modal.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(15, 23, 42, 0.5);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 10000;
    backdrop-filter: blur(4px);
  `;

    modal.innerHTML = `
    <div style="
      background: var(--panel-bg);
      border-radius: 12px;
      padding: 32px;
      max-width: 500px;
      width: 90%;
      box-shadow: 0 20px 60px rgba(15, 23, 42, 0.3);
      position: relative;
      border: 1px solid var(--panel-border);
    ">
      <button class="modal-close" style="
        position: absolute;
        top: 16px;
        right: 16px;
        background: transparent;
        border: none;
        font-size: 24px;
        color: var(--slate-500);
        cursor: pointer;
        padding: 4px 8px;
        line-height: 1;
        transition: color 0.2s;
      ">×</button>
      <h2 style="
        font-size: 24px;
        font-weight: 600;
        color: var(--slate-800);
        margin: 0 0 24px 0;
      ">${title}</h2>
      ${content}
    </div>
  `;

    // Close on background click
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        modal.remove();
      }
    });

    // Close button hover effect
    const closeBtn = modal.querySelector('.modal-close') as HTMLElement;
    if (closeBtn) {
      closeBtn.addEventListener('click', () => modal.remove());
      closeBtn.addEventListener('mouseover', () => {
        closeBtn.style.color = 'var(--slate-700)';
      });
      closeBtn.addEventListener('mouseout', () => {
        closeBtn.style.color = 'var(--slate-500)';
      });
    }

    return modal;
  };

  // Show group assignment modal
  const showGroupAssignmentModal = async (panelData: any) => {
    // Get project ID from URL
    const pathParts = window.location.pathname.split('/');
    const projectsIndex = pathParts.indexOf('projects');
    const projectId = projectsIndex >= 0 ? pathParts[projectsIndex + 1] : null;

    if (!projectId) {
      alert('Project ID not found');
      return;
    }

    // Fetch all groups for this project
    const token = localStorage.getItem('auth_token');
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/groups/${projectId}`, {
        method: 'GET',
        headers: headers,
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch groups: ${response.statusText}`);
      }

      const data = await response.json();
      const availableGroups = data.groups || [];

      // Get currently assigned group IDs
      const assignedGroupIds = (panelData.groups || []).map((pg: any) => pg.group.id);
      const unassignedGroups = availableGroups.filter((g: any) => !assignedGroupIds.includes(g.id));

      // Create modal content
      let modalContent = '';

      if (unassignedGroups.length === 0) {
        // Show message when all groups are assigned
        modalContent = `
        <div style="text-align: center; padding: 20px 0;">
          <i class="fas fa-check-circle" style="font-size: 48px; color: var(--success); margin-bottom: 16px;"></i>
          <p style="color: var(--slate-500); font-size: 15px; margin-bottom: 24px;">All groups are already assigned to this panel</p>
        </div>
        <div style="display: flex; justify-content: center;">
          <button class="modal-close-btn" style="
            padding: 10px 24px;
            border: 1px solid var(--slate-200);
            background: var(--panel-bg);
            color: var(--slate-600);
            border-radius: 8px;
            font-size: 14px;
            font-weight: 500;
            cursor: pointer;
            transition: all 0.2s;
          ">Close</button>
        </div>
      `;

        const modal = createModal('Add Group to Selected Panels', modalContent);
        document.body.appendChild(modal);

        const closeBtn = modal.querySelector('.modal-close-btn') as HTMLButtonElement;
        closeBtn.addEventListener('click', () => modal.remove());
        return;
      }

      // Show dropdown when there are unassigned groups
      modalContent = `
      <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--slate-700);">Group to Add</label>
      <select id="group-select" style="
        width: 100%;
        padding: 12px;
        border: 2px solid var(--slate-200);
        border-radius: 8px;
        font-size: 14px;
        color: var(--slate-800);
        background: var(--panel-bg);
        cursor: pointer;
        margin-bottom: 24px;
      ">
        <option value="">Select group to add</option>
        ${unassignedGroups.map((g: any) => `<option value="${g.id}">${g.name}</option>`).join('')}
      </select>
      <div style="display: flex; gap: 12px; justify-content: flex-end;">
        <button class="modal-cancel" style="
          padding: 10px 24px;
          border: 1px solid var(--slate-200);
          background: var(--panel-bg);
          color: var(--slate-600);
          border-radius: 8px;
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s;
        ">✕ Cancel</button>
        <button class="modal-assign" style="
          padding: 10px 24px;
          border: none;
          background: var(--primary);
          color: white;
          border-radius: 8px;
          font-size: 14px;
          font-weight: 500;
          cursor: pointer;
          transition: all 0.2s;
        ">✓ Assign</button>
      </div>
    `;

      const modal = createModal('Add Group to Selected Panels', modalContent);
      document.body.appendChild(modal);

      // Handle assign button
      const assignBtn = modal.querySelector('.modal-assign') as HTMLButtonElement;
      const cancelBtn = modal.querySelector('.modal-cancel') as HTMLButtonElement;
      const selectEl = modal.querySelector('#group-select') as HTMLSelectElement;

      assignBtn.addEventListener('click', async () => {
        const selectedGroupId = selectEl.value;
        if (selectedGroupId) {
          modal.remove();
          await assignPanelToGroup(panelData.id, selectedGroupId, projectId);
        } else {
          alert('Please select a group');
        }
      });

      cancelBtn.addEventListener('click', () => modal.remove());
    } catch (error) {
      console.error('Error fetching groups:', error);
      alert('Failed to fetch groups');
    }
  };

  // Assign panel to group
  const assignPanelToGroup = async (panelId: string, groupId: string, projectId: string) => {
    const token = localStorage.getItem('auth_token');
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/groups/${projectId}/${groupId}/panels`, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ panelIds: [panelId] }),
      });

      if (!response.ok) {
        throw new Error(`Failed to assign panel to group: ${response.statusText}`);
      }

      console.log('✅ Panel assigned to group successfully');

      // Refresh the panel data and UI without full page reload
      await refreshPanelData(panelId);
    } catch (error) {
      console.error('Error assigning panel to group:', error);
      alert('Failed to assign panel to group');
    }
  };

  // Remove panel from group
  const removePanelFromGroup = async (panelId: string, groupId: string) => {
    const pathParts = window.location.pathname.split('/');
    const projectsIndex = pathParts.indexOf('projects');
    const projectId = projectsIndex >= 0 ? pathParts[projectsIndex + 1] : null;

    if (!projectId) {
      alert('Project ID not found');
      return;
    }

    const token = localStorage.getItem('auth_token');
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/groups/${projectId}/${groupId}/panels`, {
        method: 'DELETE',
        headers: headers,
        body: JSON.stringify({ panelIds: [panelId] }),
      });

      if (!response.ok) {
        throw new Error(`Failed to remove panel from group: ${response.statusText}`);
      }

      console.log('✅ Panel removed from group successfully');

      // Refresh the panel data and UI without full page reload
      await refreshPanelData(panelId);
    } catch (error) {
      console.error('Error removing panel from group:', error);
      alert('Failed to remove panel from group');
    }
  };

  // Show status assignment modal
  const showStatusAssignmentModal = async (panelData: any) => {
    // Get project ID from URL
    const pathParts = window.location.pathname.split('/');
    const projectsIndex = pathParts.indexOf('projects');
    const projectId = projectsIndex >= 0 ? pathParts[projectsIndex + 1] : null;

    if (!projectId) {
      alert('Project ID not found');
      return;
    }

    // Get currently assigned status IDs
    const assignedStatusIds = (panelData.statuses || []).map((ps: any) => ps.status.id);
    const unassignedStatuses = elementStatuses.filter((s: any) => !assignedStatusIds.includes(s.id));

    // Create modal content
    let modalContent = '';

    if (unassignedStatuses.length === 0) {
      // Show message when all statuses are assigned
      modalContent = `
        <div style="text-align: center; padding: 20px 0;">
          <i class="fas fa-check-circle" style="font-size: 48px; color: var(--success); margin-bottom: 16px;"></i>
          <p style="color: var(--slate-500); font-size: 15px; margin-bottom: 24px;">All statuses are already assigned to this panel</p>
        </div>
        <div style="display: flex; justify-content: center;">
          <button class="modal-close-btn" style="
            padding: 10px 24px;
            border: 1px solid var(--slate-200);
            background: var(--panel-bg);
            color: var(--slate-600);
            border-radius: 8px;
            font-size: 14px;
            font-weight: 500;
            cursor: pointer;
            transition: all 0.2s;
          ">Close</button>
        </div>
      `;

      const modal = createModal('Add Status to Selected Panels', modalContent);
      document.body.appendChild(modal);

      const closeBtn = modal.querySelector('.modal-close-btn') as HTMLButtonElement;
      closeBtn.addEventListener('click', () => modal.remove());
      return;
    }

    // Show dropdown when there are unassigned statuses
    modalContent = `
    <label style="display: block; margin-bottom: 8px; font-weight: 500; color: var(--slate-700);">Status to Add</label>
    <select id="status-select" style="
      width: 100%;
      padding: 12px;
      border: 2px solid var(--slate-200);
      border-radius: 8px;
      font-size: 14px;
      color: var(--slate-800);
      background: var(--panel-bg);
      cursor: pointer;
      margin-bottom: 24px;
    ">
      <option value="">Select status to add</option>
      ${unassignedStatuses.map((s: any) => `<option value="${s.id}" style="color: ${s.color};">${s.name}</option>`).join('')}
    </select>
    <div style="display: flex; gap: 12px; justify-content: flex-end;">
      <button class="modal-cancel" style="
        padding: 10px 24px;
        border: 1px solid var(--slate-200);
        background: var(--panel-bg);
        color: var(--slate-600);
        border-radius: 8px;
        font-size: 14px;
        font-weight: 500;
        cursor: pointer;
        transition: all 0.2s;
      ">✕ Cancel</button>
      <button class="modal-assign" style="
        padding: 10px 24px;
        border: none;
        background: var(--primary);
        color: white;
        border-radius: 8px;
        font-size: 14px;
        font-weight: 500;
        cursor: pointer;
        transition: all 0.2s;
      ">✓ Assign</button>
    </div>
  `;

    const modal = createModal('Add Status to Selected Panels', modalContent);
    document.body.appendChild(modal);

    // Handle assign button
    const assignBtn = modal.querySelector('.modal-assign') as HTMLButtonElement;
    const cancelBtn = modal.querySelector('.modal-cancel') as HTMLButtonElement;
    const selectEl = modal.querySelector('#status-select') as HTMLSelectElement;

    assignBtn.addEventListener('click', async () => {
      const selectedStatusId = selectEl.value;
      if (selectedStatusId) {
        modal.remove();
        await assignPanelStatus(panelData.id, selectedStatusId, projectId);
      } else {
        alert('Please select a status');
      }
    });

    cancelBtn.addEventListener('click', () => modal.remove());
  };

  // Assign status to panel
  const assignPanelStatus = async (panelId: string, statusId: string, projectId: string) => {
    const token = localStorage.getItem('auth_token');
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const response = await fetch(`${API_BASE_URL}/status-management/assign-to-panels`, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({
          panelIds: [panelId],
          statusId: statusId,
          projectId: parseInt(projectId)
        }),
      });

      if (!response.ok) {
        throw new Error(`Failed to assign status to panel: ${response.statusText}`);
      }

      console.log('✅ Status assigned to panel successfully');

      // Refresh the panel data and UI without full page reload
      await refreshPanelData(panelId);
    } catch (error) {
      console.error('Error assigning status to panel:', error);
      alert('Failed to assign status to panel');
    }
  };

  // Remove status from panel
  const removePanelStatus = async (panelId: string, statusId: string) => {
    const pathParts = window.location.pathname.split('/');
    const projectsIndex = pathParts.indexOf('projects');
    const projectId = projectsIndex >= 0 ? pathParts[projectsIndex + 1] : null;

    if (!projectId) {
      alert('Project ID not found');
      return;
    }

    const token = localStorage.getItem('auth_token');
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      // Use PanelStatus delete endpoint
      const response = await fetch(`${API_BASE_URL}/status-management/remove-from-panels`, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({
          panelIds: [panelId],
          projectId: parseInt(projectId)
        }),
      });

      if (!response.ok) {
        throw new Error(`Failed to remove status from panel: ${response.statusText}`);
      }

      console.log('✅ Status removed from panel successfully');

      // Refresh the panel data and UI without full page reload
      await refreshPanelData(panelId);
    } catch (error) {
      console.error('Error removing status from panel:', error);
      alert('Failed to remove status from panel');
    }
  };

  // Refresh panel data after assignment/removal (no page reload)
  const refreshPanelData = async (panelId: string) => {
    const pathParts = window.location.pathname.split('/');
    const projectsIndex = pathParts.indexOf('projects');
    const projectId = projectsIndex >= 0 ? pathParts[projectsIndex + 1] : null;

    if (!projectId) {
      console.error('Project ID not found');
      return;
    }

    try {
      // Fetch updated panel data from database
      const token = localStorage.getItem('auth_token');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const response = await fetch(`${API_BASE_URL}/panels/${projectId}/all`, {
        method: 'GET',
        headers: headers,
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch panel data: ${response.statusText}`);
      }

      const data = await response.json();
      const updatedPanel = data.panels?.find((p: any) => p.id === panelId);

      if (updatedPanel) {
        console.log('✅ Panel data refreshed:', updatedPanel);

        // Update the cache with fresh panel data
        const cachedPanel = panelDataCache.get(panelId);
        if (cachedPanel) {
          // Update the cached panel object with new groups and statuses
          cachedPanel.groups = updatedPanel.groups || [];
          cachedPanel.statuses = updatedPanel.statuses || [];
          console.log('✅ Panel cache updated for ID:', panelId);
        }

        // Update the Element Information panel with fresh data
        const nodeData = {
          localId: updatedPanel.metadata?.ifcElementId ? parseInt(updatedPanel.metadata.ifcElementId) : null,
          name: updatedPanel.name || updatedPanel.tag || 'Unnamed',
          type: updatedPanel.objectType || 'Unknown',
          tag: updatedPanel.tag,
          id: updatedPanel.id,
          elementId: updatedPanel.elementId,
          metadata: updatedPanel.metadata,
          category: 'element',
          children: [],
          panelData: updatedPanel,
        } as any;

        // Re-render the groups and status sections in Element Info Panel
        const groupsList = document.getElementById('element-groups-list');
        const statusList = document.getElementById('element-status-list');

        if (groupsList && statusList) {
          renderElementGroupsFromPanel(updatedPanel, groupsList);
          renderElementStatusFromPanel(updatedPanel, statusList);
          console.log('✅ Element Info Panel UI updated successfully');
        }

        // Also refresh the Groups Panel and Status Panel on the left sidebar
        await fetchGroupsFromDatabase(projectId);
        await fetchStatusesFromDatabase(projectId);
        console.log('✅ Groups and Status panels refreshed');

        // Refresh the submission badge to show updated unread count
        if (nodeData.localId) {
          await fetchAndDisplaySubmissionBadge(nodeData.localId, panelId);
          console.log('✅ Submission badge refreshed');
        }
      } else {
        console.error('Panel not found in response');
      }
    } catch (error) {
      console.error('Error refreshing panel data:', error);
      alert('Failed to refresh panel data. Please refresh the page.');
    }
  };

  // Update active status dropdown from panel data
  const updateActiveStatusDropdownFromPanel = (panelData: any) => {
    const activeStatusSelect = document.getElementById("element-active-status") as HTMLSelectElement;
    if (!activeStatusSelect) return;

    // Clear existing options
    activeStatusSelect.innerHTML = '<option value="">No status assigned</option>';

    // Get all available statuses from elementStatuses (fetched from database)
    if (elementStatuses && elementStatuses.length > 0) {
      elementStatuses.forEach((status: any) => {
        const option = document.createElement("option");
        option.value = status.id;
        option.textContent = status.name;
        option.style.color = status.color;

        // Check if this status is assigned to the panel
        const isAssigned = panelData.statuses?.some((ps: any) => ps.status.id === status.id);
        if (isAssigned) {
          option.selected = true;
        }

        activeStatusSelect.appendChild(option);
      });
    }
  };

  // Render element groups
  const renderElementGroups = (connections: ElementConnections) => {
    const groupsList = document.getElementById("element-groups-list");
    if (!groupsList) return;

    groupsList.innerHTML = "";

    // Find groups that contain this element (checking by panel IDs from database)
    const elementGroups = groups.filter(g => {
      // Check if element is in the group's panelGroups (new structure)
      if (g.panelGroups) {
        return g.panelGroups.some(pg => pg.panel.id === connections.elementId.toString());
      }
      // Check if element is in the group's panels (old structure)
      if (g.panels) {
        return g.panels.some(panel => panel.id === connections.elementId.toString());
      }
      // Fallback to elementIds if available
      if (g.elementIds) {
        return g.elementIds.includes(connections.elementId.toString());
      }
      return false;
    });

    if (elementGroups.length === 0) {
      groupsList.innerHTML = `
      <div class="empty-state" style="padding: 20px; text-align: center;">
        <i class="fas fa-layer-group" style="font-size: 32px; opacity: 0.3; margin-bottom: 8px;"></i>
        <p style="font-size: 13px; color: var(--slate-500);">Not assigned to any groups</p>
        <p style="font-size: 12px; color: var(--slate-400); margin-top: 4px;">Manage groups from the Project Dashboard</p>
      </div>
    `;
    } else {
      elementGroups.forEach(group => {
        const statusConfig = getGroupStatusDisplay(group.status);
        const tag = document.createElement("div");
        tag.className = "element-group-tag";
        tag.innerHTML = `
        <div class="element-tag-content">
          <i class="fas fa-layer-group element-tag-icon"></i>
          <span>${group.name}</span>
        </div>
        <span class="status-badge" style="background: ${statusConfig.bgColor}; color: ${statusConfig.color}; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 600;">
          ${statusConfig.label}
        </span>
      `;

        groupsList.appendChild(tag);
      });
    }
  };

  // Render element status
  const renderElementStatus = (connections: ElementConnections) => {
    const statusList = document.getElementById("element-status-list");
    if (!statusList) return;

    statusList.innerHTML = "";

    const assignedStatuses = elementStatuses.filter(s => connections.statusIds.includes(s.id));

    if (assignedStatuses.length === 0) {
      const addBtn = document.createElement("button");
      addBtn.className = "add-element-btn";
      addBtn.innerHTML = '<i class="fas fa-plus"></i> Assign Status';
      addBtn.onclick = () => openSelectStatusModal(connections.elementId);
      statusList.appendChild(addBtn);
    } else {
      assignedStatuses.forEach(status => {
        const tag = document.createElement("div");
        tag.className = "element-status-tag";
        tag.style.borderLeftColor = status.color;

        const iconClass = getIconClass(status.icon);
        tag.innerHTML = `
        <div class="element-tag-content">
          <i class="fas ${iconClass} element-tag-icon" style="color: ${status.color};"></i>
          <span>${status.name}</span>
        </div>
        <button class="element-tag-remove" data-status-id="${status.id}">
          <i class="fas fa-times"></i>
        </button>
      `;

        const removeBtn = tag.querySelector(".element-tag-remove");
        removeBtn?.addEventListener("click", () => {
          removeStatusFromElement(connections.elementId, status.id);
        });

        // Click to change status
        tag.onclick = (e) => {
          if (!(e.target as HTMLElement).closest(".element-tag-remove")) {
            openSelectStatusModal(connections.elementId);
          }
        };

        statusList.appendChild(tag);
      });
    }
  };

  // Remove group from element
  // Groups are now managed in dashboard (read-only in viewer)

  // Remove status from element
  const removeStatusFromElement = (elementId: number, statusId: string) => {
    const connections = getElementConnections(elementId);
    connections.statusIds = connections.statusIds.filter(id => id !== statusId);

    // If the removed status was the active status, clear it
    if (connections.activeStatusId === statusId) {
      connections.activeStatusId = undefined;
    }

    saveConnections(elementConnections);
    updateElementInfoPanel({ localId: elementId } as TreeNodeData);
  };

  // Group assignment removed - groups are managed in dashboard only

  // Select Status Modal
  const selectStatusModal = document.getElementById("selectStatusModal");
  const selectStatusModalCloseBtn = document.getElementById("select-status-modal-close-btn");
  const cancelSelectStatusBtn = document.getElementById("cancel-select-status-btn");
  const doneSelectStatusBtn = document.getElementById("done-select-status-btn");
  const selectStatusList = document.getElementById("select-status-list");

  let tempSelectedStatusIds: string[] = [];

  const openSelectStatusModal = (elementId: number) => {
    if (!selectStatusModal || !selectStatusList) return;

    const connections = getElementConnections(elementId);
    tempSelectedStatusIds = [...connections.statusIds];

    // Render status list
    selectStatusList.innerHTML = "";

    if (elementStatuses.length === 0) {
      selectStatusList.innerHTML = `
      <div class="empty-state">
        <p>No statuses available</p>
        <p style="margin-top: 8px;">Statuses are managed from the Project Dashboard</p>
      </div>
    `;
    } else {
      elementStatuses.forEach(status => {
        const item = document.createElement("div");
        item.className = "select-item";

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = tempSelectedStatusIds.includes(status.id);
        checkbox.dataset.statusId = status.id;

        const content = document.createElement("div");
        content.className = "select-item-content";
        content.innerHTML = `
        <div class="select-item-name">${status.name}</div>
      `;

        const iconClass = getIconClass(status.icon);
        const icon = document.createElement("i");
        icon.className = `fas ${iconClass} select-item-icon`;
        icon.style.color = status.color;

        item.appendChild(checkbox);
        item.appendChild(content);
        item.appendChild(icon);

        // Toggle checkbox on click
        item.onclick = (e) => {
          if (e.target !== checkbox) {
            checkbox.checked = !checkbox.checked;
          }
          const statusId = checkbox.dataset.statusId!;
          if (checkbox.checked) {
            if (!tempSelectedStatusIds.includes(statusId)) {
              tempSelectedStatusIds.push(statusId);
            }
          } else {
            tempSelectedStatusIds = tempSelectedStatusIds.filter(id => id !== statusId);
          }
        };

        selectStatusList.appendChild(item);
      });
    }

    selectStatusModal.classList.add("show");
  };

  const closeSelectStatusModal = () => {
    if (selectStatusModal) {
      selectStatusModal.classList.remove("show");
    }
  };

  if (selectStatusModalCloseBtn) {
    selectStatusModalCloseBtn.addEventListener("click", closeSelectStatusModal);
  }

  if (cancelSelectStatusBtn) {
    cancelSelectStatusBtn.addEventListener("click", closeSelectStatusModal);
  }

  if (selectStatusModal) {
    selectStatusModal.addEventListener("click", (e) => {
      if (e.target === selectStatusModal) {
        closeSelectStatusModal();
      }
    });
  }

  if (doneSelectStatusBtn) {
    doneSelectStatusBtn.addEventListener("click", () => {
      if (currentElementId !== null) {
        const connections = getElementConnections(currentElementId);
        connections.statusIds = tempSelectedStatusIds;
        saveConnections(elementConnections);
        updateElementInfoPanel({ localId: currentElementId } as TreeNodeData);
      }
      closeSelectStatusModal();
    });
  }

  /* MD
    ### 📱 QR Code & Submissions System
    Generate QR codes for elements and manage submissions
  */

  // Submissions storage
  const SUBMISSIONS_STORAGE_KEY = "bim-element-submissions";

  const loadSubmissions = (): ElementSubmission[] => {
    try {
      const stored = localStorage.getItem(SUBMISSIONS_STORAGE_KEY);
      return stored ? JSON.parse(stored) : [];
    } catch (error) {
      console.error("Error loading submissions:", error);
      return [];
    }
  };

  let elementSubmissions: ElementSubmission[] = loadSubmissions();

  // Update active status dropdown
  const updateActiveStatusDropdown = (connections: ElementConnections) => {
    const activeStatusSelect = document.getElementById("element-active-status") as HTMLSelectElement;
    if (!activeStatusSelect) {
      console.warn("Active status select element not found");
      return;
    }

    console.log("Updating active status dropdown for element:", connections.elementId);
    console.log("Assigned status IDs:", connections.statusIds);
    console.log("All statuses:", elementStatuses);

    activeStatusSelect.innerHTML = '<option value="">No status assigned</option>';

    const assignedStatuses = elementStatuses.filter(s => connections.statusIds.includes(s.id));
    console.log("Filtered element statuses:", assignedStatuses);

    assignedStatuses.forEach(status => {
      const option = document.createElement("option");
      option.value = status.id;
      option.textContent = status.name;
      if (status.id === connections.activeStatusId) {
        option.selected = true;
      }
      activeStatusSelect.appendChild(option);
    });

    // Handle status change
    activeStatusSelect.onchange = () => {
      const selectedStatusId = activeStatusSelect.value;
      connections.activeStatusId = selectedStatusId;
      saveConnections(elementConnections);
      console.log("Active status changed to:", selectedStatusId);
    };
  };

  // Helper to fetch and display submission badge (unread count)
  const fetchAndDisplaySubmissionBadge = async (elementId: number, panelId: string) => {
    const badge = document.getElementById('submission-count');
    if (!badge) return;

    try {
      const token = localStorage.getItem('auth_token');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const response = await fetch(`${API_BASE_URL}/status-management/history/${panelId}`, {
        method: 'GET',
        headers: headers,
      });

      if (!response.ok) return;

      const data = await response.json();
      console.log('🔔 Badge data received:', data);
      // Backend now calculates unread count based on database records
      const unreadCount = data.unreadCount !== undefined ? data.unreadCount : 0;
      console.log('🔔 Calculated unread count:', unreadCount);

      badge.textContent = unreadCount.toString();

      // Show badge if there are unread items
      badge.style.display = unreadCount > 0 ? 'flex' : 'none';

    } catch (e) {
      console.error('Failed to fetch submission count', e);
      badge.style.display = 'none';
    }
  };

  // Update submission count badge (Legacy - kept for compatibility but unused for badge)
  const updateSubmissionCount = (elementId: number) => {
    // This function is replaced by fetchAndDisplaySubmissionBadge which handles unread counts
  };

  // QR Code Modal
  const qrModal = document.getElementById("qrModal");
  const qrModalCloseBtn = document.getElementById("qr-modal-close-btn");
  const closeQrBtn = document.getElementById("close-qr-btn");
  const showQrBtn = document.getElementById("show-qr-btn");
  const qrCanvas = document.getElementById("qr-canvas") as HTMLCanvasElement;

  const showQRCode = async (elementId: number) => {
    if (!qrModal || !qrCanvas) return;

    // Extract project ID from current URL
    const pathParts = window.location.pathname.split('/').filter(part => part.length > 0);
    const projectsIndex = pathParts.indexOf('projects');
    const projectId = projectsIndex !== -1 && pathParts[projectsIndex + 1]
      ? pathParts[projectsIndex + 1]
      : '1';

    console.log('📍 Current URL:', window.location.pathname);
    console.log('📍 Path parts:', pathParts);
    console.log('📍 Extracted project ID:', projectId);

    // Show loading state
    const qrContainer = qrModal.querySelector('.qr-container') as HTMLElement;
    const qrInfo = qrModal.querySelector('.qr-info') as HTMLElement;

    if (qrContainer) {
      qrContainer.innerHTML = `
        <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 300px;">
          <div style="width: 40px; height: 40px; border: 4px solid #334155; border-top: 4px solid #64748b; border-radius: 50%; animation: spin 1s linear infinite;"></div>
          <p style="margin-top: 16px; color: #94a3b8;">Generating QR code...</p>
        </div>
        <style>
          @keyframes spin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
          }
        </style>
      `;
    }

    qrModal.classList.add("show");

    try {
      const panelRecord = await fetchPanelByExpressId(elementId);
      // Get auth token
      const token = localStorage.getItem('auth_token');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      // Call backend API to generate or retrieve QR code
      const response = await fetch(`${API_BASE_URL}/qr-codes/generate`, {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({
          panelId: panelRecord?.id || localIdPanelMap.get(elementId)?.id || elementId.toString(),
          projectId: parseInt(projectId)
        })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.message || `Failed to generate QR code: ${response.statusText}`);
      }

      const data = await response.json();
      console.log('✅ QR code data received:', data);

      // Generate dynamic QR code URL
      const baseUrl = window.location.origin;
      const qrUrl = `${baseUrl}/qr/${data.qrCode.id}`;

      console.log('🔲 Generating QR code for:', qrUrl);

      // Clear loading state and add canvas
      if (qrContainer) {
        qrContainer.innerHTML = '';
        const canvas = document.createElement('canvas');
        canvas.id = 'qr-canvas';
        qrContainer.appendChild(canvas);

        // Generate QR code on the new canvas
        await QRCode.toCanvas(canvas, qrUrl, {
          width: 300,
          margin: 2,
          errorCorrectionLevel: 'H',
          color: {
            dark: '#000000',
            light: '#FFFFFF'
          }
        });
      }

      // Update info section with panel name and print options
      if (qrInfo) {
        // Print the real panel name (BIMSF panel mark / renamed name), not the internal
        // Revit element code such as "BIMSF-SSMA-S-3625162-54(58):1042546".
        const bimsfKeysForElement = new Set<string>();
        const localIdSuffix = `:${elementId}`;
        bimsfLocalToKey.forEach((key, mapKey) => {
          if (mapKey.endsWith(localIdSuffix)) bimsfKeysForElement.add(key);
        });
        const viewerBimsfKey = bimsfKeysForElement.size === 1 ? [...bimsfKeysForElement][0] : null;
        const viewerBimsfMark = viewerBimsfKey ? (bimsfDisplayByKey.get(viewerBimsfKey) || viewerBimsfKey) : null;
        const panelName = resolveQrPanelLabel(panelRecord, data.panel, viewerBimsfMark);
        qrInfo.innerHTML = `
          <div style="margin-bottom: 16px;">
            <h4 style="margin: 0 0 8px 0; font-size: 16px; font-weight: 600; color: #94a3b8;">
              ${panelName}
            </h4>
            <p style="margin: 0; font-size: 13px; color: #94a3b8;">
              Scan this QR code to view element details and submit reports
            </p>
          </div>
          <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 12px;">
            <input type="checkbox" id="print-with-name" checked style="width: 16px; height: 16px; cursor: pointer; accent-color: #64748b;" />
            <label for="print-with-name" style="margin: 0; font-size: 13px; color: #94a3b8; cursor: pointer; user-select: none;">
              Include panel name on QR code
            </label>
          </div>
          <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 16px;">
            <input type="checkbox" id="print-with-logo" checked style="width: 16px; height: 16px; cursor: pointer; accent-color: #64748b;" />
            <label for="print-with-logo" style="margin: 0; font-size: 13px; color: #94a3b8; cursor: pointer; user-select: none;">
              Include company logo on QR code
            </label>
          </div>
          <div style="display: flex; gap: 8px;">
            <button id="download-jpg-btn" style="
              flex: 1;
              padding: 12px 24px;
              background: #475569;
              color: white;
              border: none;
              border-radius: 8px;
              font-size: 14px;
              font-weight: 600;
              cursor: pointer;
              transition: all 0.2s;
              display: flex;
              align-items: center;
              justify-content: center;
              gap: 8px;
            " onmouseover="this.style.background='#64748b'" onmouseout="this.style.background='#475569'">
              <i class="fas fa-download"></i>
              JPG
            </button>
            <button id="download-pdf-btn" style="
              flex: 1;
              padding: 12px 24px;
              background: #475569;
              color: white;
              border: none;
              border-radius: 8px;
              font-size: 14px;
              font-weight: 600;
              cursor: pointer;
              transition: all 0.2s;
              display: flex;
              align-items: center;
              justify-content: center;
              gap: 8px;
            " onmouseover="this.style.background='#64748b'" onmouseout="this.style.background='#475569'">
              <i class="fas fa-file-pdf"></i>
              PDF
            </button>
          </div>
        `;

        // Add download button event listeners
        const downloadJpgBtn = qrInfo.querySelector('#download-jpg-btn') as HTMLButtonElement;
        const downloadPdfBtn = qrInfo.querySelector('#download-pdf-btn') as HTMLButtonElement;
        const printWithNameCheckbox = qrInfo.querySelector('#print-with-name') as HTMLInputElement;
        const printWithLogoCheckbox = qrInfo.querySelector('#print-with-logo') as HTMLInputElement;

        if (downloadJpgBtn) {
          downloadJpgBtn.addEventListener('click', () => {
            const includeName = printWithNameCheckbox?.checked ?? true;
            const includeLogo = printWithLogoCheckbox?.checked ?? true;
            downloadStickerJPG(qrUrl, panelName, includeName, includeLogo);
          });
        }

        if (downloadPdfBtn) {
          downloadPdfBtn.addEventListener('click', () => {
            const includeName = printWithNameCheckbox?.checked ?? true;
            const includeLogo = printWithLogoCheckbox?.checked ?? true;
            downloadStickerPDF(qrUrl, panelName, includeName, includeLogo);
          });
        }
      }

    } catch (error: any) {
      console.error("Error generating QR code:", error);

      // Show error state
      if (qrContainer) {
        qrContainer.innerHTML = `
          <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 300px; color: #e74c3c;">
            <i class="fas fa-exclamation-triangle" style="font-size: 48px; margin-bottom: 16px;"></i>
            <p style="margin: 0; font-size: 16px; font-weight: 600;">Failed to generate QR code</p>
            <p style="margin: 8px 0 0 0; font-size: 14px; color: #666; text-align: center; max-width: 80%;">${error.message || 'Please try again later'}</p>
          </div>
        `;
      }
    }
  };

  // Download sticker as JPG function 
  const downloadStickerJPG = async (qrUrl: string, panelName: string, includeName: boolean, includeLogo: boolean = true) => {
    try {
      // Sticker dimensions: 3" x 1.5" LANDSCAPE at 300 DPI for print quality
      const DPI = 300;
      const stickerWidth = 3 * DPI;
      const stickerHeight = 1.5 * DPI;
      const qrSize = 1.2 * DPI;

      // Create main canvas for the sticker
      const stickerCanvas = document.createElement('canvas');
      stickerCanvas.width = stickerWidth;
      stickerCanvas.height = stickerHeight;
      const ctx = stickerCanvas.getContext('2d');

      if (!ctx) {
        throw new Error('Could not get canvas context');
      }

      // Fill background with white
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, stickerWidth, stickerHeight);

      // Generate QR code first
      const qrCanvas = document.createElement('canvas');
      await QRCode.toCanvas(qrCanvas, qrUrl, {
        width: qrSize,
        margin: 0,
        errorCorrectionLevel: 'H',
        color: {
          dark: '#000000',
          light: '#FFFFFF'
        }
      });

      // Draw QR code
      const qrX = 60;
      const qrY = (stickerHeight - qrSize) / 2;
      ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

      // ========================================
      // LOGO RENDERING
      // ========================================
      let logoY = 20;
      let logoHeight = 0;

      try {
        const logo = new Image();
        logo.crossOrigin = 'anonymous';

        await new Promise<void>((resolve, reject) => {
          logo.onload = () => resolve();
          logo.onerror = () => reject(new Error('Failed to load logo'));

          logo.src = '/Uniqube_QR_logo.jpg';
        });

        const rightAreaX = qrX + qrSize + 40;
        const rightAreaWidth = stickerWidth - rightAreaX - 30;
        const maxLogoHeight = 200;

        let logoWidth = logo.width;
        logoHeight = logo.height;

        const scaleWidth = rightAreaWidth / logoWidth;
        const scaleHeight = maxLogoHeight / logoHeight;
        const scale = Math.min(scaleWidth, scaleHeight, 1);

        logoWidth = logoWidth * scale;
        logoHeight = logoHeight * scale;

        const logoX = stickerWidth - logoWidth - 30;
        logoY = 20;

        if (includeLogo) {
          ctx.drawImage(logo, logoX, logoY, logoWidth, logoHeight);
        }
      } catch (err) {
        console.warn('Could not load logo for layout calculation', err);
      }


      if (includeName && panelName) {

        const minPaddingFromQR = 20;
        const preferredPaddingFromEdge = 100;
        const minPaddingFromEdge = 50;

        const textAreaStartX = qrX + qrSize + minPaddingFromQR;


        ctx.fillStyle = '#000000';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';


        let fontSize = 72;
        ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;


        let textAreaEndX = stickerWidth - preferredPaddingFromEdge;
        let textAreaWidth = textAreaEndX - textAreaStartX;


        let textWidth = ctx.measureText(panelName).width;


        if (textWidth > textAreaWidth) {
          textAreaEndX = stickerWidth - minPaddingFromEdge;
          textAreaWidth = textAreaEndX - textAreaStartX;
        }



        let lines = [panelName];
        let isMultiLine = false;


        let tempFontSize = fontSize;
        while (ctx.measureText(panelName).width > textAreaWidth && tempFontSize > 40) {
          tempFontSize -= 2;
          ctx.font = `700 ${tempFontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
        }


        if (ctx.measureText(panelName).width > textAreaWidth) {
          isMultiLine = true;

          const mid = Math.floor(panelName.length / 2);
          const separators = ['_', '-', ' '];
          let splitIndex = -1;
          let minDistance = panelName.length;


          for (let i = 0; i < panelName.length; i++) {
            if (separators.includes(panelName[i])) {
              const distance = Math.abs(i - mid);
              if (distance < minDistance) {
                minDistance = distance;
                splitIndex = i;
              }
            }
          }


          if (splitIndex === -1) {
            splitIndex = mid;
          } else {

            splitIndex += 1;
          }

          lines = [
            panelName.substring(0, splitIndex),
            panelName.substring(splitIndex)
          ];


          fontSize = 72;
          ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
        }

        // Adjust font size for the lines
        let maxLineWidth = 0;
        lines.forEach(line => {
          const width = ctx.measureText(line).width;
          if (width > maxLineWidth) maxLineWidth = width;
        });

        while (maxLineWidth > textAreaWidth && fontSize > 24) {
          fontSize -= 2;
          ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;


          maxLineWidth = 0;
          lines.forEach(line => {
            const width = ctx.measureText(line).width;
            if (width > maxLineWidth) maxLineWidth = width;
          });
        }


        const logoBottom = logoY + logoHeight + 10;
        const stickerBottom = stickerHeight - 10;
        const availableVerticalSpace = stickerBottom - logoBottom;
        const verticalCenter = logoBottom + (availableVerticalSpace / 2);

        const lineHeight = fontSize * 1.1;

        if (isMultiLine) {
          const line1Y = verticalCenter - (lineHeight / 2) + (fontSize * 0.1);
          const line2Y = verticalCenter + (lineHeight / 2) + (fontSize * 0.1);

          const textX = textAreaEndX;

          const width1 = ctx.measureText(lines[0]).width;
          const width2 = ctx.measureText(lines[1]).width;

          if (width1 < width2) {
            const bottomLineStart = textX - width2;
            const bottomLineCenter = bottomLineStart + (width2 / 2);

            const topLineStart = bottomLineCenter - (width1 / 2);

            ctx.textAlign = 'left';
            ctx.fillText(lines[0], topLineStart, line1Y);

            ctx.textAlign = 'right';
            ctx.fillText(lines[1], textX, line2Y);
          } else {
            ctx.fillText(lines[0], textX, line1Y, textAreaWidth);
            ctx.fillText(lines[1], textX, line2Y, textAreaWidth);
          }
        } else {
          const textY = verticalCenter + (fontSize * 0.1);
          const textX = textAreaEndX;
          ctx.fillText(panelName, textX, textY, textAreaWidth);
        }
      }

      // Convert canvas to JPG and download
      stickerCanvas.toBlob((blob) => {
        if (!blob) {
          throw new Error('Failed to generate sticker image');
        }

        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${panelName.replace(/[^a-z0-9]/gi, '_')}_sticker.jpg`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        // console.log('✅ Sticker downloaded successfully');
      }, 'image/jpeg', 0.95);

    } catch (error) {
      console.error('Error generating sticker:', error);
      alert('Failed to generate sticker. Please try again.');
    }
  };

  // Download sticker as PDF function
  const downloadStickerPDF = async (qrUrl: string, panelName: string, includeName: boolean, includeLogo: boolean = true) => {
    try {
      // Use same dimensions as JPG: 3" x 1.5" LANDSCAPE at 300 DPI
      const DPI = 300;
      const stickerWidth = 3 * DPI;
      const stickerHeight = 1.5 * DPI;
      const qrSize = 1.2 * DPI;

      // Create main canvas for the sticker (same as JPG)
      const stickerCanvas = document.createElement('canvas');
      stickerCanvas.width = stickerWidth;
      stickerCanvas.height = stickerHeight;
      const ctx = stickerCanvas.getContext('2d');

      if (!ctx) {
        throw new Error('Failed to get canvas context');
      }

      // Fill white background
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, stickerWidth, stickerHeight);

      // Generate QR code
      const qrCanvas = document.createElement('canvas');
      await QRCode.toCanvas(qrCanvas, qrUrl, {
        width: qrSize,
        margin: 0,
        errorCorrectionLevel: 'H',
        color: {
          dark: '#000000',
          light: '#FFFFFF'
        }
      });

      const qrX = 60;
      const qrY = (stickerHeight - qrSize) / 2;
      ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

      // ========================================
      // LOGO RENDERING (Optional)
      // ========================================
      // Set includeLogo to false to disable logo rendering
      // This can be controlled via the "Include company logo" checkbox in the UI

      // Declare logo position variables (used later for text positioning)
      // Always load logo to calculate dimensions and preserve text layout
      let logoY = 20;
      let logoHeight = 0;

      try {
        // Load and draw logo
        const logo = new Image();
        logo.crossOrigin = 'anonymous';

        await new Promise<void>((resolve, reject) => {
          logo.onload = () => resolve();
          logo.onerror = () => reject(new Error('Failed to load logo'));
          logo.src = '/Uniqube_QR_logo.jpg';
        });

        const rightAreaX = qrX + qrSize + 40;
        const rightAreaWidth = stickerWidth - rightAreaX - 30;
        const maxLogoHeight = 200;

        let logoWidth = logo.width;
        logoHeight = logo.height;

        const scaleWidth = rightAreaWidth / logoWidth;
        const scaleHeight = maxLogoHeight / logoHeight;
        const scale = Math.min(scaleWidth, scaleHeight, 1);

        logoWidth = logoWidth * scale;
        logoHeight = logoHeight * scale;

        const logoX = stickerWidth - logoWidth - 30;
        logoY = 20;

        if (includeLogo) {
          ctx.drawImage(logo, logoX, logoY, logoWidth, logoHeight);
        }
      } catch (err) {
        console.warn('Could not load logo for layout calculation', err);
      }

      // Draw panel name (same logic as JPG)
      if (includeName && panelName) {
        const minPaddingFromQR = 20;
        const preferredPaddingFromEdge = 100;
        const minPaddingFromEdge = 50;

        const textAreaStartX = qrX + qrSize + minPaddingFromQR;

        ctx.fillStyle = '#000000';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';

        let fontSize = 72;
        ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;

        let textAreaEndX = stickerWidth - preferredPaddingFromEdge;
        let textAreaWidth = textAreaEndX - textAreaStartX;

        let textWidth = ctx.measureText(panelName).width;

        if (textWidth > textAreaWidth) {
          textAreaEndX = stickerWidth - minPaddingFromEdge;
          textAreaWidth = textAreaEndX - textAreaStartX;
        }

        let lines = [panelName];
        let isMultiLine = false;

        let tempFontSize = fontSize;
        while (ctx.measureText(panelName).width > textAreaWidth && tempFontSize > 40) {
          tempFontSize -= 2;
          ctx.font = `700 ${tempFontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
        }

        if (ctx.measureText(panelName).width > textAreaWidth) {
          isMultiLine = true;
          const mid = Math.floor(panelName.length / 2);
          const separators = ['_', '-', ' '];
          let splitIndex = -1;
          let minDistance = panelName.length;

          for (let i = 0; i < panelName.length; i++) {
            if (separators.includes(panelName[i])) {
              const distance = Math.abs(i - mid);
              if (distance < minDistance) {
                minDistance = distance;
                splitIndex = i;
              }
            }
          }

          if (splitIndex === -1) {
            splitIndex = mid;
          } else {
            splitIndex += 1;
          }

          lines = [
            panelName.substring(0, splitIndex),
            panelName.substring(splitIndex)
          ];

          fontSize = 72;
          ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;
        }

        let maxLineWidth = 0;
        lines.forEach(line => {
          const width = ctx.measureText(line).width;
          if (width > maxLineWidth) maxLineWidth = width;
        });

        while (maxLineWidth > textAreaWidth && fontSize > 24) {
          fontSize -= 2;
          ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif`;

          maxLineWidth = 0;
          lines.forEach(line => {
            const width = ctx.measureText(line).width;
            if (width > maxLineWidth) maxLineWidth = width;
          });
        }

        const logoBottom = logoY + logoHeight + 10;
        const stickerBottom = stickerHeight - 10;
        const availableVerticalSpace = stickerBottom - logoBottom;
        const verticalCenter = logoBottom + (availableVerticalSpace / 2);

        const lineHeight = fontSize * 1.1;

        if (isMultiLine) {
          const line1Y = verticalCenter - (lineHeight / 2) + (fontSize * 0.1);
          const line2Y = verticalCenter + (lineHeight / 2) + (fontSize * 0.1);

          const textX = textAreaEndX;

          const width1 = ctx.measureText(lines[0]).width;
          const width2 = ctx.measureText(lines[1]).width;

          if (width1 < width2) {
            const bottomLineStart = textX - width2;
            const bottomLineCenter = bottomLineStart + (width2 / 2);
            const topLineStart = bottomLineCenter - (width1 / 2);

            ctx.textAlign = 'left';
            ctx.fillText(lines[0], topLineStart, line1Y);

            ctx.textAlign = 'right';
            ctx.fillText(lines[1], textX, line2Y);
          } else {
            ctx.fillText(lines[0], textX, line1Y, textAreaWidth);
            ctx.fillText(lines[1], textX, line2Y, textAreaWidth);
          }
        } else {
          const textY = verticalCenter + (fontSize * 0.1);
          const textX = textAreaEndX;
          ctx.fillText(panelName, textX, textY, textAreaWidth);
        }
      }

      // Convert canvas to image data URL
      const imageDataUrl = stickerCanvas.toDataURL('image/jpeg', 0.95);

      // Create a new window for PDF printing
      const printWindow = window.open('', '_blank');
      if (!printWindow) {
        throw new Error('Failed to open print window. Please allow popups.');
      }

      // Write HTML with the sticker image and print styles
      printWindow.document.write(`
        <!DOCTYPE html>
        <html>
          <head>
            <title>QR Code Sticker - ${panelName}</title>
            <style>
              @page {
                size: landscape;
                margin: 0;
              }
              * {
                margin: 0;
                padding: 0;
                box-sizing: border-box;
              }
              html, body {
                width: 100%;
                height: 100%;
                margin: 0;
                padding: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                background: white;
              }
              img {
                max-width: 90%;
                max-height: 90%;
                width: auto;
                height: auto;
                display: block;
                object-fit: contain;
              }
              @media print {
                html, body {
                  width: 100%;
                  height: 100%;
                  display: flex;
                  align-items: center;
                  justify-content: center;
                }
                img {
                  max-width: 90%;
                  max-height: 90%;
                }
              }
            </style>
          </head>
          <body>
            <img src="${imageDataUrl}" alt="QR Code Sticker" />
            <script>
              window.onload = function() {
                setTimeout(function() {
                  window.print();
                  setTimeout(function() { 
                    window.close(); 
                  }, 100);
                }, 500);
              };
            </script>
          </body>
        </html>
      `);
      printWindow.document.close();

    } catch (error) {
      console.error('Error generating PDF sticker:', error);
      alert('Failed to generate PDF sticker. Please try again.');
    }
  };


  const closeQRModal = () => {
    if (qrModal) {
      qrModal.classList.remove("show");
    }
  };

  const showQRForBimsfMark = async (panelKey: string) => {
    const key = String(panelKey || "").toLowerCase();
    const byModel = bimsfIndex.get(key);
    let localId: number | undefined;
    if (byModel) {
      for (const ids of byModel.values()) {
        if (ids?.length) {
          localId = ids[0];
          break;
        }
      }
    }
    if (localId == null) {
      console.warn("showQRForBimsfMark: no geometry for", key);
      return;
    }
    await showQRCode(localId);
  };

  (window as any).__uniqubeViewer = {
    ...(window as any).__uniqubeViewer,
    showQRCode,
    showQRForBimsfMark,
  };

  if (showQrBtn) {
    showQrBtn.addEventListener("click", () => {
      if (currentElementId !== null) {
        showQRCode(currentElementId);
      }
    });
  }

  if (qrModalCloseBtn) {
    qrModalCloseBtn.addEventListener("click", closeQRModal);
  }

  if (closeQrBtn) {
    closeQrBtn.addEventListener("click", closeQRModal);
  }

  if (qrModal) {
    qrModal.addEventListener("click", (e) => {
      if (e.target === qrModal) {
        closeQRModal();
      }
    });
  }

  // Submissions Modal
  const submissionsModal = document.getElementById("submissionsModal");
  const submissionsModalCloseBtn = document.getElementById("submissions-modal-close-btn");
  const closeSubmissionsBtn = document.getElementById("close-submissions-btn");
  const showSubmissionsBtn = document.getElementById("show-submissions-btn");
  const submissionsList = document.getElementById("submissions-list");

  const renderSubmissions = (elementId: number) => {
    if (!submissionsList) return;

    const elementSubs = elementSubmissions.filter(s => s.elementId === elementId);

    if (elementSubs.length === 0) {
      submissionsList.innerHTML = `
      <div class="empty-submissions">
        <i class="fas fa-inbox"></i>
        <p>No submissions yet for this element</p>
      </div>
    `;
      return;
    }

    submissionsList.innerHTML = "";

    // Sort by timestamp (newest first)
    elementSubs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    elementSubs.forEach(sub => {
      const status = elementStatuses.find(s => s.id === sub.statusId);
      const timestamp = new Date(sub.timestamp).toLocaleString();
      const iconClass = status ? getIconClass(status.icon) : 'fa-circle';

      const subItem = document.createElement("div");
      subItem.className = "submission-item";

      subItem.innerHTML = `
      <div class="submission-header">
        <div class="submission-status">
          <i class="fas ${iconClass}" style="color: ${status?.color || '#00e5ff'};"></i>
          <span>${status?.name || 'Unknown Status'}</span>
        </div>
        <div class="submission-timestamp">${timestamp}</div>
      </div>
      <div class="submission-note">${sub.note}</div>
      <div class="submission-reporter">
        <i class="fas fa-user"></i>
        <span>${sub.reporter}</span>
      </div>
    `;

      submissionsList.appendChild(subItem);
    });
  };

  const showSubmissionsModal = async (elementId: number) => {
    if (!submissionsModal || !submissionsList) return;

    // Show loading state
    submissionsList.innerHTML = `
      <div class="empty-submissions">
        <i class="fas fa-spinner fa-spin"></i>
        <p>Loading submissions...</p>
      </div>
    `;
    submissionsModal.classList.add("show");

    try {
      // Get the panel UUID from the element ID using localIdPanelMap
      const panelData = localIdPanelMap.get(elementId);

      if (!panelData || !panelData.id) {
        console.error('Panel data not found for element ID:', elementId);
        submissionsList.innerHTML = `
          <div class="empty-submissions">
            <i class="fas fa-exclamation-triangle" style="color: #e74c3c;"></i>
            <p>Panel data not found</p>
            <p style="font-size: 12px; opacity: 0.7; margin-top: 8px;">Element ID: ${elementId}</p>
          </div>
        `;
        return;
      }

      const panelId = panelData.id; // This is the UUID string
      console.log(`📊 Fetching status history for panel: ${panelId} (element ID: ${elementId})`);

      // Fetch status history from database
      const token = localStorage.getItem('auth_token');
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };

      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
        console.log('🔑 Sending token for history fetch:', token.substring(0, 10) + '...');
      } else {
        console.warn('⚠️ No token found in localStorage for history fetch');
      }

      const response = await fetch(`${API_BASE_URL}/status-management/history/${panelId}`, {
        method: 'GET',
        headers: headers,
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch status history: ${response.statusText}`);
      }

      const data = await response.json();
      const history = data.history || [];
      const allStatuses = data.allStatuses || [];

      // Create a map for quick status lookup
      const statusMap = new Map();
      allStatuses.forEach((s: any) => statusMap.set(s.id, s));

      console.log(`✅ Fetched ${history.length} history entries for panel ${panelId}`);

      // Mark submissions as viewed in the database
      try {
        await fetch(`${API_BASE_URL}/status-management/history/${panelId}/mark-viewed`, {
          method: 'POST',
          headers: headers,
          body: JSON.stringify({})
        });
      } catch (e) {
        console.warn('Failed to mark submissions as viewed:', e);
      }

      // Update badge immediately to 0 (hidden) since we are viewing them
      const badge = document.getElementById('submission-count');
      if (badge) badge.style.display = 'none';

      // Render the history
      if (history.length === 0) {
        submissionsList.innerHTML = `
          <div class="empty-submissions">
            <i class="fas fa-inbox"></i>
            <p>No submissions yet for this element</p>
          </div>
        `;
        return;
      }

      submissionsList.innerHTML = "";

      history.forEach((entry: any) => {
        const status = entry.status;
        const timestamp = new Date(entry.createdAt).toLocaleString();
        const iconClass = status ? getIconClass(status.icon) : 'fa-circle';

        // Parse note and snapshot
        let note = entry.notes || '';
        let snapshotIds: string[] = [];

        if (note.includes('\n\n---\nSNAPSHOT:')) {
          const parts = note.split('\n\n---\nSNAPSHOT:');
          note = parts[0];
          try {
            snapshotIds = JSON.parse(parts[1]);
          } catch (e) {
            console.error('Error parsing snapshot:', e);
          }
        }

        // Extract reporter name from notes if it exists
        let reporterName = entry.user?.name || 'Unknown';

        // Check if notes contain "Reporter: " prefix
        if (note.startsWith('Reporter: ')) {
          const lines = note.split('\n');
          const reporterLine = lines[0].replace('Reporter: ', '');
          reporterName = reporterLine;
          note = lines.slice(1).join('\n').trim();
        }

        const subItem = document.createElement("div");
        subItem.className = "submission-item";

        // Add click handler to show detail modal
        subItem.onclick = () => showSubmissionDetail(entry, status, reporterName, note, snapshotIds, statusMap);

        // Action color class
        const actionClass = entry.action === 'ASSIGNED' ? 'assigned' : (entry.action === 'REMOVED' ? 'removed' : (entry.action === 'UPDATED' ? 'updated' : ''));

        // Generate snapshot HTML (limited/compact - just icons like the STATUS screenshot)
        const snapshotHtml = snapshotIds.length > 0 ? `
          <div class="submission-snapshot" style="display: flex; gap: 8px; align-items: center;">
            ${snapshotIds.slice(0, 4).map(id => {
          const s = statusMap.get(id);
          if (!s) return '';
          return `
                <div style="color: ${s.color}; font-size: 16px; display: flex; align-items: center; justify-content: center; width: 24px; height: 24px;" title="${s.name}">
                  <i data-lucide="${getIconClass(s.icon)}"></i>
                </div>
              `;
        }).join('')}
            ${snapshotIds.length > 4 ? `<div style="font-size: 12px; color: var(--slate-400); font-weight: 600;">+${snapshotIds.length - 4}</div>` : ''}
          </div>
        ` : '';

        subItem.innerHTML = `
          <div class="submission-header">
            <div class="submission-status">
              <i data-lucide="${iconClass}" style="color: ${status?.color || '#00e5ff'};"></i>
              <span>${status?.name || 'Unknown Status'}</span>
              <span class="submission-action ${actionClass}" style="margin-left: 8px; font-size: 11px; opacity: 0.9;">(${entry.action})</span>
            </div>
            <div class="submission-timestamp">${timestamp}</div>
          </div>
          ${note ? `<div class="submission-note">${note}</div>` : ''}
          <div style="display: flex; align-items: center; justify-content: space-between; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--slate-100);">
            <div class="submission-reporter">
              <i class="fas fa-user"></i>
              <span>${reporterName}</span>
            </div>
            ${snapshotHtml}
          </div>
        `;

        submissionsList.appendChild(subItem);
      });

      // Initialize Lucide icons after rendering
      setTimeout(() => initializeLucideIcons(), 50);

    } catch (error) {
      console.error('Error loading status history:', error);
      submissionsList.innerHTML = `
        <div class="empty-submissions">
          <i class="fas fa-exclamation-triangle" style="color: #e74c3c;"></i>
          <p>Failed to load submissions</p>
          <p style="font-size: 12px; opacity: 0.7; margin-top: 8px;">Please try again later</p>
        </div>
      `;
    }
  };

  // Show submission detail modal
  const showSubmissionDetail = (entry: any, status: any, reporterName: string, note: string, snapshotIds: string[], statusMap: Map<string, any>) => {
    const detailModal = document.getElementById("submissionDetailModal");
    const detailContent = document.getElementById("submission-detail-content");

    if (!detailModal || !detailContent) return;

    const timestamp = new Date(entry.createdAt).toLocaleString();
    const iconClass = status ? getIconClass(status.icon) : 'fa-circle';
    const actionColor = entry.action === 'ASSIGNED' ? '#10b981' : (entry.action === 'REMOVED' ? '#ef4444' : (entry.action === 'UPDATED' ? '#3b82f6' : 'var(--slate-500)'));

    // Generate full snapshot HTML (pill style like the Statuses screenshot)
    const fullSnapshotHtml = snapshotIds.length > 0 ? `
      <div>
        <div style="font-size: 14px; font-weight: 600; color: var(--slate-700); margin-bottom: 12px;">
          <i data-lucide="layers" style="margin-right: 6px;"></i>Panel Status Snapshot
        </div>
        <div style="display: flex; flex-wrap: wrap; gap: 12px;">
          ${snapshotIds.map(id => {
      const s = statusMap.get(id);
      if (!s) return '';
      // Create a light background color based on the status color (using opacity)
      // Since we can't easily manipulate hex to rgba here without a helper, we'll use a generic light background
      // and use the status color for the text/icon/border
      return `
              <div style="
                display: flex; 
                align-items: center; 
                gap: 8px; 
                padding: 8px 16px; 
                background: ${s.color}15; 
                border-radius: 8px; 
                border: 1px solid ${s.color}40; 
                color: ${s.color};
                font-weight: 500;
                font-size: 14px;
              ">
                <i data-lucide="${getIconClass(s.icon)}" style="font-size: 16px;"></i>
                <span>${s.name}</span>
              </div>
            `;
    }).join('')}
        </div>
      </div>
    ` : '';

    detailContent.innerHTML = `
      <div style="display: flex; flex-direction: column; gap: 24px;">
        <div style="padding: 20px; background: var(--slate-50); border-radius: 12px; border-left: 4px solid ${status?.color || '#00e5ff'}; box-shadow: 0 2px 4px rgba(0,0,0,0.05);">
          <div style="display: flex; align-items: center; gap: 16px;">
            <div style="
              width: 48px; 
              height: 48px; 
              border-radius: 12px; 
              background: ${status?.color || '#00e5ff'}20; 
              display: flex; 
              align-items: center; 
              justify-content: center;
            ">
              <i data-lucide="${iconClass}" style="color: ${status?.color || '#00e5ff'}; font-size: 24px;"></i>
            </div>
            <div>
              <div style="font-size: 20px; font-weight: 700; color: var(--slate-900);">${status?.name || 'Unknown Status'}</div>
              <div style="font-size: 14px; color: var(--slate-500); margin-top: 4px;">
                <span style="font-weight: 700; color: ${actionColor};">${entry.action}</span> on ${timestamp}
              </div>
            </div>
          </div>
        </div>

        ${note ? `
          <div>
            <div style="font-size: 14px; font-weight: 600; color: var(--slate-700); margin-bottom: 8px;">
              <i data-lucide="sticky-note" style="margin-right: 6px;"></i>Notes
            </div>
            <div style="padding: 16px; background: white; border-radius: 8px; border: 1px solid var(--slate-200); color: var(--slate-700); line-height: 1.6; white-space: pre-wrap;">
              ${note}
            </div>
          </div>
        ` : ''}

        ${fullSnapshotHtml}

        <div>
          <div style="font-size: 14px; font-weight: 600; color: var(--slate-700); margin-bottom: 8px;">
            <i data-lucide="user" style="margin-right: 6px;"></i>Reporter
          </div>
          <div style="padding: 12px 16px; background: var(--slate-50); border-radius: 8px; color: var(--slate-900); font-weight: 500; display: inline-block;">
            ${reporterName}
          </div>
        </div>
      </div>
    `;

    detailModal.classList.add("show");

    // Initialize Lucide icons after rendering
    setTimeout(() => initializeLucideIcons(), 50);
  };

  // Close submission detail modal
  const closeSubmissionDetailModal = () => {
    const detailModal = document.getElementById("submissionDetailModal");
    if (detailModal) {
      detailModal.classList.remove("show");
    }
  };

  const submissionDetailCloseBtn = document.getElementById("submission-detail-modal-close-btn");
  const closeSubmissionDetailBtn = document.getElementById("close-submission-detail-btn");
  const submissionDetailModal = document.getElementById("submissionDetailModal");

  if (submissionDetailCloseBtn) {
    submissionDetailCloseBtn.addEventListener("click", closeSubmissionDetailModal);
  }

  if (closeSubmissionDetailBtn) {
    closeSubmissionDetailBtn.addEventListener("click", closeSubmissionDetailModal);
  }

  if (submissionDetailModal) {
    submissionDetailModal.addEventListener("click", (e) => {
      if (e.target === submissionDetailModal) {
        closeSubmissionDetailModal();
      }
    });
  }

  const closeSubmissionsModalFn = () => {
    if (submissionsModal) {
      submissionsModal.classList.remove("show");
    }
  };

  if (showSubmissionsBtn) {
    showSubmissionsBtn.addEventListener("click", () => {
      if (currentElementId !== null) {
        showSubmissionsModal(currentElementId);
      }
    });
  }

  if (submissionsModalCloseBtn) {
    submissionsModalCloseBtn.addEventListener("click", closeSubmissionsModalFn);
  }

  if (closeSubmissionsBtn) {
    closeSubmissionsBtn.addEventListener("click", closeSubmissionsModalFn);
  }

  if (submissionsModal) {
    submissionsModal.addEventListener("click", (e) => {
      if (e.target === submissionsModal) {
        closeSubmissionsModalFn();
      }
    });
  }

  // Fetch groups and statuses from database
  if (projectIdFromUrl) {
    emitProgress(90, 'Loading groups and statuses...');
    fetchGroupsFromDatabase(projectIdFromUrl);
    fetchStatusesFromDatabase(projectIdFromUrl);
  }

  /* Discipline model visibility (MEP / STR / ARCH toolbar buttons) */
  const wireDisciplineButtons = () => {
    const buttons = document.querySelectorAll('.discipline-btn');
    buttons.forEach((btn) => {
      if ((btn as any).__disciplineWired) return;
      (btn as any).__disciplineWired = true;
      btn.addEventListener('click', async () => {
        if (btn.hasAttribute('disabled')) return;
        const disc = btn.getAttribute('data-discipline') as DisciplineKey | null;
        if (!disc || !(disc in disciplineVisible)) return;
        await setDisciplineVisible(disc, !disciplineVisible[disc]);
      });
    });
    updateDisciplineButtonsUi();
  };
  wireDisciplineButtons();

  (window as any).__uniqubeViewer = {
    ...(window as any).__uniqubeViewer,
    setDisciplineVisible,
    getDisciplineVisible: () => ({ ...disciplineVisible }),
    getModelDisciplines: () => Object.fromEntries(modelDisciplineById),
    showQRCode,
    showQRForBimsfMark,
  };

  console.log('🎉 That Open Engine viewer initialized successfully!');
  emitProgress(100, 'Ready');

  // Return viewer instance with 2D views support
  return {
    components,
    world,
    fragments,
    views2d,
    obcFragments
  };
}