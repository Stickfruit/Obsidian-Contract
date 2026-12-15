import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  ActiveCinematic,
  ArrestedFighterInfo,
  CameraPreset,
  CityCollider,
  CityLightAnchor,
  CityZone,
  ConsumableItemId,
  GamePhase,
  GameSnapshot,
  HotelFloor,
  HotelHeistState,
  HotelRoomId,
  LanguageCode,
  LimbId,
  LimbMap,
  MapId,
  NpcAlertState,
  NpcRole,
  OutfitId,
  PlayMode,
  PrisonNeeds,
  RadarBlip,
  RealismMode,
  RegenStage,
  ShopItemId,
  SideMissionItem,
  StealthState,
  TalkTargetInfo,
  VoiceCaption,
  WalkableSurface,
  WeaponId,
  WeatherType,
} from '../types/game';
import { UI_STRINGS } from '../i18n/translations';
import { SoundAndVoiceEngine } from '../audio/soundEngine';
import {
  applyAnatomicalState,
  applyAssassinOutfit,
  applyNpcRagdollPose,
  applyRagdollPose,
  createAssassinRig,
  createNpcRig,
  createSeveredHeadWithSpineRig,
  createSeveredNpcArmDebris,
  setAssassinCrashInjuries,
  setAssassinWeaponVisual,
  updateClothPhysics,
  type AssassinRig,
  type NpcHitZone,
  type NpcRig,
} from './characterRig';
import {
  buildCityDistrict,
  type BirdPerchSpec,
  type DestructibleGlassSpec,
  type DriveableVehicleSpec,
  type DumpsterSpec,
  type ExtraMissionSpot,
  type HotelRoomDoorSpec,
  type HotelVexSpec,
  type HouseSpec,
  type PlaneWallBounds,
  type PrisonStationsSpec,
  type TrashStopSpec,
  type UtilityPoleSpec,
  type WantedPosterSlot,
} from './cityBuilder';
import {
  buildCoastMap,
  buildPlaneIncidentMap,
  buildPrisonMap,
  buildSkyCityMap,
} from './worldMapsBuilder';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';
import {
  applyEuphoriaImpulse,
  applyEuphoriaToAssassinRig,
  applyEuphoriaToNpcRig,
  createEuphoriaState,
  stepEuphoriaSimulation,
  type EuphoriaState,
  type EuphoriaWallCollisionResult,
} from './euphoriaRagdoll';

interface NpcEntity {
  id: string;
  name: string;
  role: NpcRole;
  voiceName: 'Charon' | 'Puck' | 'Kore' | 'Zephyr';
  isIndoorStore: boolean;
  storeClerkArchetype?: 'threaten' | 'beg';
  isBoutiqueResident: boolean;
  isPosterWorker: boolean;
  rig: NpcRig;
  position: THREE.Vector3;
  yaw: number;
  health: number;
  maxHealth: number;
  alertState: NpcAlertState;
  alertTimer: number;
  attackCooldown: number;
  muzzleTimer: number;
  waypoints: THREE.Vector3[];
  waypointIndex: number;
  lastKnownPlayerPos: THREE.Vector3 | null;
  speechCooldown: number;
  walkPhase: number;
  deathTimer: number;
  ragdollSeed: number;
  ragdollFallDir: 1 | -1;
  ragdollVel: THREE.Vector3;
  suspicion: number;
  callTimer: number;
  targetPosterId: string | null;
  posterHangTimer: number;
  fightTargetId?: string | null;
  fightTimer?: number;
  punchCooldown?: number;
  isDynamicSpawn?: boolean;
  isPoliceOfficer?: boolean;
  isPlayerFighter?: boolean;
  isCompanion?: boolean;
  headYaw?: number;
  headPitch?: number;
  chatPartnerId?: string | null;
  chatTimer?: number;
  chatCooldown?: number;
  dodgeTimer?: number;
  dodgeDirX?: number;
  dodgeDirZ?: number;
  surrenderTimer?: number;
  hasDroppedProp?: boolean;
  knockdownTimer?: number;
  hitFlinchTimer?: number;
  wounds?: {
    neck: boolean;
    torso: boolean;
    leftArm: boolean;
    rightArm: boolean;
    leftLeg: boolean;
    rightLeg: boolean;
  };
  severedArm?: 'left' | 'right' | null;
  activeGrabZone?: NpcHitZone | null;
  woundGrabTimer?: number;
  bleedRate?: number;
  bleedAccum?: number;
  bleedDecalAccum?: number;
  lastBleedIsStealth?: boolean;
  lastBleedHitDir?: THREE.Vector3 | null;
  isThroatCollapsed?: boolean;
  throatCollapseProgress?: number;
  witnessTriggered?: boolean;
  witnessPhase?: 'none' | 'shock_stop' | 'brisk_walk' | 'sprint';
  witnessPhaseTimer?: number;
  witnessFocusPos?: THREE.Vector3 | null;
  lastHitZone?: NpcHitZone | null;
  euphoria?: EuphoriaState | null;
  disposed: boolean;
}

interface Projectile {
  mesh: THREE.Mesh;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  fromPlayer: boolean;
  isSilent: boolean;
  isBlade?: boolean;
  damage: number;
  life: number;
}

interface SeveredDebris {
  mesh: THREE.Object3D;
  velocity: THREE.Vector3;
  angVel: THREE.Vector3;
  life: number;
}

interface ParticleBurst {
  points: THREE.Points;
  velocities: Float32Array;
  life: number;
  maxLife: number;
}

interface BirdEntity {
  root: THREE.Group;
  leftWingPivot: THREE.Group;
  rightWingPivot: THREE.Group;
  perchPos: THREE.Vector3;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  state: 'perched' | 'gliding' | 'startled';
  flapPhase: number;
  timer: number;
  isSkyBird: boolean;
  orbitAngle: number;
  orbitRadius: number;
}

interface RemotePlayerStatePayload {
  id: string;
  name: string;
  mapId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  outfit: string;
  weapon: string;
  consumable: string | null;
  inVehicle: boolean;
  vehicleVariant: string | null;
  speed: number;
  crouching: boolean;
  moving: boolean;
}

interface RemotePlayerVisual {
  id: string;
  name: string;
  rig: AssassinRig;
  carGroup: THREE.Group;
  carBodyMat: THREE.MeshStandardMaterial;
  carDisposables: Array<{ dispose: () => void }>;
  targetPos: THREE.Vector3;
  pos: THREE.Vector3;
  targetYaw: number;
  yaw: number;
  mapId: string;
  outfit: OutfitId;
  weapon: WeaponId;
  consumable: ConsumableItemId | null;
  inVehicle: boolean;
  vehicleVariant: string | null;
  crouching: boolean;
  moving: boolean;
  walkPhase: number;
}

const LIMB_IDS: LimbId[] = [
  'leftArm',
  'rightArm',
  'leftLeg',
  'rightLeg',
  'torso',
];

function createDefaultLimbs(): LimbMap {
  return {
    leftArm: { condition: 'intact', regenProgress: 0, stage: 'none' },
    rightArm: { condition: 'intact', regenProgress: 0, stage: 'none' },
    leftLeg: { condition: 'intact', regenProgress: 0, stage: 'none' },
    rightLeg: { condition: 'intact', regenProgress: 0, stage: 'none' },
    torso: { condition: 'intact', regenProgress: 0, stage: 'none' },
  };
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _camGoal = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _camDir = new THREE.Vector3();
const _skyTargetColor = new THREE.Color();
const _fogTargetColor = new THREE.Color();
const _hemiSkyTarget = new THREE.Color();
const _hemiGroundTarget = new THREE.Color();
const _keyTargetColor = new THREE.Color();
const _rimTargetColor = new THREE.Color();

interface WeatherConfig {
  skyHex: number;
  fogHex: number;
  fogDensity: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  hemiIntensity: number;
  keyHex: number;
  keyIntensity: number;
  rimHex: number;
  rimIntensity: number;
  exposure: number;
  rainOpacity: number;
  rainSpeed: number;
  sightMult: number;
  suspicionMult: number;
  hearingMult: number;
  patrolSpeedMult: number;
}

const WEATHER_ORDER: WeatherType[] = ['sunny', 'overcast', 'rain', 'fog'];
const WEATHER_CYCLE_SECONDS = 38;

const WEATHER_CONFIGS: Record<WeatherType, WeatherConfig> = {
  sunny: {
    skyHex: 0x3b6ea5,
    fogHex: 0x5c85b3,
    fogDensity: 0.0026,
    hemiSkyHex: 0xc8e4ff,
    hemiGroundHex: 0x3b4456,
    hemiIntensity: 1.58,
    keyHex: 0xfff1d6,
    keyIntensity: 2.85,
    rimHex: 0x89bbf5,
    rimIntensity: 1.15,
    exposure: 1.38,
    rainOpacity: 0,
    rainSpeed: 0,
    sightMult: 1.28,
    suspicionMult: 1.3,
    hearingMult: 1.05,
    patrolSpeedMult: 0.95,
  },
  overcast: {
    skyHex: 0x1b2638,
    fogHex: 0x222f44,
    fogDensity: 0.0064,
    hemiSkyHex: 0x8bb2ec,
    hemiGroundHex: 0x1e2432,
    hemiIntensity: 1.15,
    keyHex: 0xdbeafe,
    keyIntensity: 1.65,
    rimHex: 0x649ce0,
    rimIntensity: 0.95,
    exposure: 1.2,
    rainOpacity: 0,
    rainSpeed: 0,
    sightMult: 1.0,
    suspicionMult: 1.0,
    hearingMult: 1.0,
    patrolSpeedMult: 1.0,
  },
  rain: {
    skyHex: 0x0b1220,
    fogHex: 0x0d1526,
    fogDensity: 0.0105,
    hemiSkyHex: 0x6b8ec2,
    hemiGroundHex: 0x131924,
    hemiIntensity: 0.95,
    keyHex: 0xbcd3f5,
    keyIntensity: 1.25,
    rimHex: 0x5183c4,
    rimIntensity: 1.05,
    exposure: 1.12,
    rainOpacity: 0.44,
    rainSpeed: 24,
    sightMult: 0.7,
    suspicionMult: 0.68,
    hearingMult: 0.65,
    patrolSpeedMult: 1.05,
  },
  fog: {
    skyHex: 0x3b4859,
    fogHex: 0x455366,
    fogDensity: 0.032,
    hemiSkyHex: 0x9cb0c9,
    hemiGroundHex: 0x26303d,
    hemiIntensity: 1.05,
    keyHex: 0xcbd5e1,
    keyIntensity: 0.92,
    rimHex: 0x7c93ad,
    rimIntensity: 0.72,
    exposure: 1.08,
    rainOpacity: 0,
    rainSpeed: 0,
    sightMult: 0.44,
    suspicionMult: 0.45,
    hearingMult: 0.85,
    patrolSpeedMult: 0.78,
  },
};

const SHELTER_ANCHORS: THREE.Vector3[] = [
  new THREE.Vector3(-25, 0, -24), // Parking Garage Bay 04
  new THREE.Vector3(-20, 0, 26),  // 24H Neon Lounge
  new THREE.Vector3(24, 0, 24),   // 24H SuperMart
  new THREE.Vector3(20, 0, -26),  // Syndicate Tower Lobby
  new THREE.Vector3(-20, 0, 72),  // Atelier Vex Boutique
  new THREE.Vector3(-26, 0, -76), // Hotel Vex Lobby
  new THREE.Vector3(26, 0, 76),   // Metro Transit Station
  new THREE.Vector3(26, 0, -76),  // Meridian Bank
  new THREE.Vector3(34, 0, 36),   // Cyber Arcade
  new THREE.Vector3(-76, 0, -26), // Pawn 24H
  new THREE.Vector3(-76, 0, 26),  // Westside Lofts Lobby
  new THREE.Vector3(-26, 0, 86),  // Velvet Jazz Club
];

export class AssassinEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private textures: ProceduralTextureSet;
  private sound: SoundAndVoiceEngine;

  private cityGroup: THREE.Group | null = null;
  private colliders: CityCollider[] = [];
  private walkables: WalkableSurface[] = [];
  private lightAnchors: CityLightAnchor[] = [];
  private zones: CityZone[] = [];
  private vehicles: DriveableVehicleSpec[] = [];
  private destructibleGlass: DestructibleGlassSpec[] = [];
  private utilityPoles: UtilityPoleSpec[] = [];
  private dumpsters: DumpsterSpec[] = [];
  private wantedPosters: WantedPosterSlot[] = [];
  private npcSpawns: ReturnType<typeof buildCityDistrict>['npcSpawns'] = [];
  private disposables: Array<{ dispose: () => void }> = [];
  private persistentDisposables: Array<{ dispose: () => void }> = [];

  private pointLightPool: THREE.PointLight[] = [];

  private assassin: AssassinRig;
  private npcs: NpcEntity[] = [];
  private projectiles: Projectile[] = [];
  private debris: SeveredDebris[] = [];
  private bursts: ParticleBurst[] = [];

  private rainPoints: THREE.Points;
  private rainMat: THREE.PointsMaterial;
  private rainPositions: Float32Array;
  private weather: WeatherType = 'sunny';
  private weatherTimer = 0;
  private currentRainSpeed = 0;

  private phase: GamePhase = 'intro';
  private language: LanguageCode = 'en';
  private playerPos = new THREE.Vector3(0, 0, 44);
  private playerVelY = 0;
  private playerYaw = Math.PI;
  private prevPlayerYaw = Math.PI;
  private camYaw = 0;
  private camPitch = 0.2;
  private currentCamPos = new THREE.Vector3(0, 3, 49);
  private currentCamLook = new THREE.Vector3(0, 1.4, 44);
  private cameraPreset: CameraPreset = 'combat';

  private introTime = 0;
  private introCrashTime = -1;
  private introShake = 0;
  private introWindowRolled = false;
  private introShotFired = false;
  private introBulletHit = false;
  private introPoliceCrashed = false;
  private introTruckSaved = false;
  private introBulletMesh: THREE.Mesh | null = null;

  private currentOutfit: OutfitId = 'tactical';
  private prePrisonOutfit: OutfitId = 'tactical';
  private wantedOutfitId: OutfitId = 'tactical';
  private appearanceMenuOpen = false;
  private activeCinematic: ActiveCinematic = 'none';
  private cinematicTimer = 0;
  private boutiqueGreetingDone = false;
  private boutiqueStylistGreeted = false;
  private wasInsideBoutique = false;
  private postersTriggered = false;
  private silenceNpc: NpcEntity | null = null;
  private silenceDumpster: DumpsterSpec | null = null;
  private silenceStartPos = new THREE.Vector3();
  private silenceDumpStandPos = new THREE.Vector3();
  private silenceShotFired = false;
  private silenceDumped = false;
  private silenceLidClosed = false;
  private lockpickMinigameOpen = false;
  private lockpickTarget: 'car' | 'hotel_204' | 'house' | null = null;
  private lockpickCar: DriveableVehicleSpec | null = null;
  private lockpickHouse: HouseSpec | null = null;
  private smashCar: DriveableVehicleSpec | null = null;
  private smashWindowBroken = false;
  private smashPainCried = false;

  private hotelVex!: HotelVexSpec;
  private hotelCheckinDone = false;
  private hotelGreetingSpoken = false;
  private hotelRoomMenuOpen = false;
  private chosenHotelRoom: HotelRoomId | null = null;
  private hotelHeistState: HotelHeistState = 'none';
  private elevatorMenuOpen = false;
  private elevatorRiding = false;
  private elevatorCurrentY = 0.14;
  private elevatorTargetY = 0.14;
  private elevatorDoorProgress = 1; // 1 = open, 0 = closed
  private elevatorPhase: 'idle' | 'closing' | 'moving' | 'opening' = 'idle';

  private currentMap: MapId = 'city';
  private mapBounds = { minX: -115, maxX: 232, minZ: -115, maxZ: 160 };
  private policeDeskPos: THREE.Vector3 | null = null;
  private holdingCellPos: THREE.Vector3 | null = null;
  private cellBailPos: THREE.Vector3 | null = null;
  private cellReleasePos: THREE.Vector3 | null = null;
  private cellDoorMesh: THREE.Group | null = null;
  private cellDoorColliderIndex = -1;
  private airportDeskPos: THREE.Vector3 | null = null;
  private planeBoardPos: THREE.Vector3 | null = null;
  private supermarketCheckoutPos: THREE.Vector3 | null = null;
  private extraMissions: ExtraMissionSpot[] = [];
  private decals: THREE.Mesh[] = [];
  private mapReturnPos: THREE.Vector3 | null = null;
  private oceanShoreZ: number | null = null;
  private oceanWaterMesh: THREE.Mesh | null = null;
  private oceanBaseY: Float32Array | null = null;
  private fallDeathY: number | null = null;
  private prisonStations: PrisonStationsSpec | null = null;
  private planeWalls: PlaneWallBounds[] = [];
  private planeCabinExplodeGroup: THREE.Group | null = null;

  private hasPlaneTicketTo: 'coast' | 'sky' | null = null;
  private ticketKioskOpen = false;
  private policeMenuOpen = false;
  private supermarketOpen = false;
  private armor = 0;
  private bankDataHacked = false;
  private airportBriefcaseRecovered = false;
  private coastPackageRecovered = false;
  private skyRelayHacked = false;
  private fallPeakY = 0;
  private fallPlungeStreetY = 0;
  private fallPlungeImpactX = 0;
  private fallPlungeImpactZ = 0;
  private fallPlungeIsCityHighDrop = false;
  private fallGoreSpawned = false;
  private fallCinematicStartPos = new THREE.Vector3();
  private arrestedFighters: ArrestedFighterInfo[] = [];
  private companionsRoster: Array<{ id: string; name: string; voiceName: 'Charon' | 'Puck' | 'Kore' | 'Zephyr' }> = [];
  private inHoldingCell = false;
  private holdingCellBail = 200;
  private prisonNeeds: PrisonNeeds = { hunger: 82, energy: 86, hygiene: 82, strength: 15 };
  private prisonEscapeProgress = 0;
  private planeIntegrity = 100;
  private marshalThreatSpoken = false;
  private oceanDumpNpc: NpcEntity | null = null;
  private oceanDumpStartPos = new THREE.Vector3();
  private oceanDumpSplashed = false;
  private arrestedTargetWanted = 1;
  private arrestedTransferDone = false;
  private severedHeadRig: {
    group: THREE.Group;
    disposables: Array<{ dispose: () => void }>;
  } | null = null;
  private planeExploded = false;
  private planeCameraFrozen = false;

  private houses: HouseSpec[] = [];
  private birdPerches: BirdPerchSpec[] = [];
  private birds: BirdEntity[] = [];
  private birdDisposables: Array<{ dispose: () => void }> = [];
  private barWinePos = new THREE.Vector3();
  private villaTablePos = new THREE.Vector3();

  private cash = 250;
  private hasWine = false;
  private wineDelivered = false;
  private suitRewardClaimed = false;
  private wineCinematicServed = false;
  private wineDeliveryRewarded = false;
  private drunkTimer = 0;
  private inGameMinutes = 21 * 60 + 35;
  private phoneOpen = false;
  private watchedVideoIds = new Set<string>();
  private revealedHouses = new Set<string>();
  private robbedHouses = new Set<string>();
  private oakDriveRecovered = false;
  private peopleHelped = 0;
  private helpedNpcIds = new Set<string>();
  private poorCelebrateTimer = new Map<string, number>();

  private trashStops: TrashStopSpec[] = [];
  private trashCollectedIds = new Set<string>();

  private consumableInventory: Record<ConsumableItemId, number> = {
    energy_drink: 0,
    bento_meal: 0,
    medkit: 0,
    wine: 0,
  };
  private equippedConsumable: ConsumableItemId | null = null;

  private playMode: PlayMode = 'single';
  private realismMode: RealismMode = 'new';
  private carjackCar: DriveableVehicleSpec | null = null;
  private carjackNpc: NpcEntity | null = null;
  private carjackStartPos = new THREE.Vector3();
  private carjackPulledOut = false;
  private playerFlinchTimer = 0;
  private mpRoomCode = 'OBSIDIAN-1';
  private mpStatus: 'offline' | 'connecting' | 'connected' = 'offline';
  private mpConnectedPlayers = 1;
  private ws: WebSocket | null = null;
  private localClientId: string | null = null;
  private mpSendAccum = 0;
  private remotePlayers = new Map<string, RemotePlayerVisual>();

  private policeDispatch: {
    active: boolean;
    stage: 'idle' | 'driving' | 'halting' | 'blame_1' | 'blame_2' | 'arresting' | 'escorting';
    timer: number;
    fighterIds: [string, string] | null;
    officerIds: string[];
    cruiser: DriveableVehicleSpec | null;
    fightSpot: THREE.Vector3;
    sirenCooldown: number;
  } = {
    active: false,
    stage: 'idle',
    timer: 0,
    fighterIds: null,
    officerIds: [],
    cruiser: null,
    fightSpot: new THREE.Vector3(),
    sirenCooldown: 0,
  };

  private health = 100;
  private maxHealth = 100;
  private stamina = 100;
  private wantedLevel = 0;
  private equippedWeapon: WeaponId = 'blades';
  private weaponWheelOpen = false;
  private conversationActive = false;
  private activeTalkNpcId: string | null = null;
  private activeVehicle: DriveableVehicleSpec | null = null;

  private isRagdoll = false;
  private ragdollProgress = 0;
  private ragdollSeed = 1;
  private deathReasonKey: 'crash' | 'combat' | 'fall' | 'fall_high' | 'plane_explosion' | null = null;
  private playerEuphoria: EuphoriaState | null = null;
  private playerKnockdownRagdoll = false;
  private playerLastHitVel = new THREE.Vector3();
  private playerLastHitHeight = 1.2;
  private fallEuphoriaPhase2Init = false;

  // New-mode car rollover, scrape, and ejection state
  private rolloverCar: DriveableVehicleSpec | null = null;
  private rolloverDir = 1;
  private rolloverForwardYaw = 0;
  private rolloverStartPos = new THREE.Vector3();
  private rolloverWillExplode = false;
  private rolloverExploded = false;
  private rolloverGlassShattered = false;
  private rolloverGlassBlown = false;
  private rolloverDoorsOff = false;
  private rolloverHoodOff = false;
  private rolloverTrunkOff = false;
  private rolloverRoofOff = false;
  private rolloverFixedCamPos = new THREE.Vector3();
  private rolloverFixedCamLocked = false;
  private rolloverSlideStartPos = new THREE.Vector3();
  private rolloverInjuriesShown = false;
  private rolloverScrapeCooldown = 0;
  private rolloverBrakeTurnHold = 0;
  private pendingWastedAfterEjection = false;
  private ejectedFlightTimer = 0;

  private limbs: LimbMap = createDefaultLimbs();
  private isRegenerating = false;
  private activeRegenStage: RegenStage = 'none';
  private lastPlayedRegenStage: RegenStage = 'none';

  private attackAnim = 0;
  private attackCombo = 0;
  private attackCooldown = 0;
  private kunaiCooldown = 0;
  private walkPhase = 0;
  private footstepAccum = 0;
  private elapsedSeconds = 0;
  private totalTime = 0;

  private keys = new Set<string>();
  private crouchToggled = false;
  private pointerLocked = false;
  private isMouseDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private virtualMoveX = 0;
  private virtualMoveZ = 0;
  private virtualSprint = false;
  private virtualThrottle = 0;
  private virtualSteer = 0;
  private virtualHandbrake = false;
  private activeLookTouchId: number | null = null;
  private lastLookTouchX = 0;
  private lastLookTouchY = 0;
  private isTouchLooking = false;

  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private snapshotTimer = 0;
  private caption: VoiceCaption | null = null;
  private ttsStatus: 'initializing' | 'gemini' | 'fallback' = 'initializing';

  private onSnapshot: (snap: GameSnapshot) => void;
  private onContextLost?: () => void;
  private onRequestTalk?: (target: TalkTargetInfo) => void;

  private kunaiGeo = new THREE.ConeGeometry(0.045, 0.34, 6);
  private kunaiMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.92,
    roughness: 0.16,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.35,
  });
  private bulletGeo = new THREE.SphereGeometry(0.055, 6, 6);
  private bulletMat = new THREE.MeshBasicMaterial({ color: 0xff9f43 });
  private playerBulletMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private fogExp: THREE.FogExp2;

  constructor(
    container: HTMLElement,
    onSnapshot: (snap: GameSnapshot) => void,
    onContextLost?: () => void,
    onRequestTalk?: (target: TalkTargetInfo) => void,
  ) {
    this.container = container;
    this.onSnapshot = onSnapshot;
    this.onContextLost = onContextLost;
    this.onRequestTalk = onRequestTalk;

    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(WEATHER_CONFIGS.sunny.skyHex);
    this.fogExp = new THREE.FogExp2(
      WEATHER_CONFIGS.sunny.fogHex,
      WEATHER_CONFIGS.sunny.fogDensity,
    );
    this.scene.fog = this.fogExp;

    this.camera = new THREE.PerspectiveCamera(
      58,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      680,
    );

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(
      new RoomEnvironment(),
      0.04,
    ).texture;
    pmrem.dispose();

    this.hemiLight = new THREE.HemisphereLight(
      WEATHER_CONFIGS.sunny.hemiSkyHex,
      WEATHER_CONFIGS.sunny.hemiGroundHex,
      WEATHER_CONFIGS.sunny.hemiIntensity,
    );
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(
      WEATHER_CONFIGS.sunny.keyHex,
      WEATHER_CONFIGS.sunny.keyIntensity,
    );
    this.keyLight.position.set(24, 38, 20);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    const d = 38;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.near = 2;
    this.keyLight.shadow.camera.far = 110;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight(
      WEATHER_CONFIGS.sunny.rimHex,
      WEATHER_CONFIGS.sunny.rimIntensity,
    );
    this.rimLight.position.set(-28, 22, -26);
    this.scene.add(this.rimLight);

    const poolCount = this.isSoftwareGl ? 3 : 6;
    for (let i = 0; i < poolCount; i++) {
      const pl = new THREE.PointLight(0xffcb78, 20, 26, 1.5);
      this.scene.add(pl);
      this.pointLightPool.push(pl);
    }

    this.textures = createProceduralTextures(this.renderer);
    this.rebuildWorld();

    this.assassin = createAssassinRig(this.textures);
    this.assassin.root.position.copy(this.playerPos);
    setAssassinWeaponVisual(this.assassin, this.equippedWeapon);
    this.scene.add(this.assassin.root);
    this.persistentDisposables.push(...this.assassin.disposables);

    const rainCount = 900;
    this.rainPositions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 48;
      this.rainPositions[i * 3 + 1] = Math.random() * 22;
      this.rainPositions[i * 3 + 2] = (Math.random() - 0.5) * 48;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(this.rainPositions, 3),
    );
    this.rainMat = new THREE.PointsMaterial({
      color: 0xa4c0e6,
      size: 0.09,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(rainGeo, this.rainMat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);
    this.persistentDisposables.push(rainGeo, this.rainMat);

    this.sound = new SoundAndVoiceEngine(
      (cap) => {
        this.caption = cap;
        this.emitSnapshot();
      },
      (status) => {
        this.ttsStatus = status;
        this.emitSnapshot();
      },
    );
    this.applyWeatherImmediate('sunny');

    this.spawnNpcs();
    this.setupIntroState();
    this.updateDynamicLights();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.updateCamera(1.0);
    this.emitSnapshot();
    this.startLoop();
  }

  private getIntroVehicles() {
    const playerCar = this.vehicles.find((v) => v.id === 'car_0') ?? this.vehicles[0];
    const policeCars = this.vehicles.filter((v) => v.isPoliceCruiser);
    const policeCar =
      policeCars.find((v) => v.id === 'police_cruiser') ?? policeCars[0];
    const policeCar2 = policeCars.find((v) => v !== policeCar);
    const policeCar3 = policeCars.find(
      (v) => v !== policeCar && v !== policeCar2,
    );
    const garbageTruck =
      this.vehicles.find((v) => v.id === 'car_garbage_plaza') ??
      this.vehicles.find((v) => v.variant === 'garbage_truck');
    return { playerCar, policeCar, policeCar2, policeCar3, garbageTruck };
  }

  private setupIntroState() {
    this.phase = 'intro';
    this.introTime = 0;
    this.introCrashTime = -1;
    this.introShake = 0;
    this.introWindowRolled = false;
    this.introShotFired = false;
    this.introBulletHit = false;
    this.introPoliceCrashed = false;
    this.introTruckSaved = false;
    this.assassin.root.visible = false;

    if (!this.introBulletMesh) {
      const bGeo = new THREE.SphereGeometry(0.03, 8, 6);
      const bMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      this.introBulletMesh = new THREE.Mesh(bGeo, bMat);
      this.introBulletMesh.scale.set(1, 1, 6);
      this.scene.add(this.introBulletMesh);
    }
    this.introBulletMesh.visible = false;

    // Move stationary Central Avenue NPC cars onto side streets so the chase avenue is unobstructed
    for (const tid of ['car_14', 'car_15']) {
      const tc = this.vehicles.find((v) => v.id === tid);
      if (tc) {
        tc.position.set(tid === 'car_14' ? 54.9 : -54.9, 0.08, 12);
        tc.root.position.copy(tc.position);
      }
    }

    const { playerCar, policeCar, policeCar2, policeCar3, garbageTruck } =
      this.getIntroVehicles();
    if (playerCar) {
      playerCar.isNpcTraffic = false;
      playerCar.position.set(-2.4, 0.08, 86);
      playerCar.yaw = Math.PI;
      playerCar.speed = 24;
      playerCar.driverHands.visible = false;
      playerCar.driverModel.visible = true;
      playerCar.driverModel.position.set(0.36, 0.96, -0.18);
      playerCar.driverModel.rotation.set(0, 0, 0);
      if (playerCar.driverPistol) playerCar.driverPistol.visible = false;
      if (playerCar.leftWindowPane) {
        playerCar.leftWindowPane.visible = true;
        playerCar.leftWindowPane.position.y = 1.18;
      }
      playerCar.root.position.copy(playerCar.position);
      playerCar.root.rotation.y = playerCar.yaw;
      const col = this.colliders[playerCar.colliderIndex];
      if (col) col.height = -1;
      this.playerPos.copy(playerCar.position);
    }

    const setupPursuer = (
      pc: DriveableVehicleSpec | undefined,
      x: number,
      z: number,
    ) => {
      if (!pc) return;
      pc.isNpcTraffic = false;
      pc.position.set(x, 0.08, z);
      pc.yaw = Math.PI;
      pc.speed = 24.5;
      pc.driverModel.visible = true;
      pc.driverModel.position.set(0.36, 0.96, -0.18);
      pc.driverModel.rotation.set(0, 0, 0);
      pc.windshieldBroken = false;
      pc.windshield.visible = true;
      pc.sideWindows.visible = true;
      if (pc.bloodDecal) pc.bloodDecal.visible = false;
      if (pc.driverHead) pc.driverHead.rotation.set(0, 0, 0);
      pc.root.position.copy(pc.position);
      pc.root.rotation.y = pc.yaw;
      const col = this.colliders[pc.colliderIndex];
      if (col) col.height = -1;
    };

    setupPursuer(policeCar, -2.4, 96.5);
    setupPursuer(policeCar2, 2.2, 99.0);
    setupPursuer(policeCar3, -0.6, 106.5);

    if (garbageTruck) {
      garbageTruck.isNpcTraffic = false;
      garbageTruck.position.set(24, 0.08, -100.8);
      garbageTruck.yaw = -Math.PI / 2;
      garbageTruck.speed = 0;
      garbageTruck.driverModel.visible = true;
      garbageTruck.root.position.copy(garbageTruck.position);
      garbageTruck.root.rotation.y = garbageTruck.yaw;
      const col = this.colliders[garbageTruck.colliderIndex];
      if (col) col.height = -1;
    }

    this.sound.playPoliceSiren();
  }

  public skipIntro() {
    if (this.phase !== 'intro') return;
    if (this.introBulletMesh) this.introBulletMesh.visible = false;
    const { playerCar, policeCar, policeCar2, policeCar3, garbageTruck } =
      this.getIntroVehicles();
    if (playerCar) {
      playerCar.isNpcTraffic = false;
      playerCar.position.set(-6.2, 0.08, -93.8);
      playerCar.yaw = Math.PI + 0.92;
      playerCar.speed = 0;
      playerCar.driverHands.visible = false;
      playerCar.driverModel.visible = false;
      playerCar.driverModel.position.set(0.36, 0.96, -0.18);
      playerCar.driverModel.rotation.set(0, 0, 0);
      if (playerCar.driverPistol) playerCar.driverPistol.visible = false;
      playerCar.root.position.copy(playerCar.position);
      playerCar.root.rotation.y = playerCar.yaw;
      if (this.introCrashTime < 0) {
        this.damageVehicleAt(playerCar, 24, 'front');
      }
    }
    if (policeCar && !this.introPoliceCrashed) {
      policeCar.position.set(1.3, 0.08, -18);
      policeCar.yaw = Math.PI - 0.65;
      policeCar.speed = 0;
      policeCar.windshieldBroken = true;
      policeCar.windshield.visible = true;
      if (policeCar.bloodDecal) policeCar.bloodDecal.visible = true;
      if (policeCar.driverHead) policeCar.driverHead.rotation.set(-0.32, 0.22, -0.34);
      policeCar.root.position.copy(policeCar.position);
      policeCar.root.rotation.y = policeCar.yaw;
      this.damageVehicleAt(policeCar, 18, 'front');
    }
    if (policeCar2 && !this.introPoliceCrashed) {
      policeCar2.position.set(3.2, 0.08, -21.2);
      policeCar2.yaw = Math.PI + 0.42;
      policeCar2.speed = 0;
      policeCar2.root.position.copy(policeCar2.position);
      policeCar2.root.rotation.y = policeCar2.yaw;
      this.damageVehicleAt(policeCar2, 18, 'front');
    }
    if (policeCar3) {
      policeCar3.position.set(-3.2, 0.08, -12);
      policeCar3.yaw = Math.PI + 0.18;
      policeCar3.speed = 0;
      policeCar3.root.position.copy(policeCar3.position);
      policeCar3.root.rotation.y = policeCar3.yaw;
    }
    if (garbageTruck) {
      garbageTruck.isNpcTraffic = false;
      garbageTruck.position.set(-2.2, 0.08, -98.6);
      garbageTruck.yaw = -Math.PI * 0.62;
      garbageTruck.speed = 0;
      garbageTruck.driverModel.visible = true;
      garbageTruck.root.position.copy(garbageTruck.position);
      garbageTruck.root.rotation.y = garbageTruck.yaw;
    }
    this.introCrashTime = 6.9;
    this.phase = 'briefing';
    this.camera.fov = 58;
    this.camera.updateProjectionMatrix();
    this.emitSnapshot();
  }

  private clearParticlesAndDebris() {
    this.projectiles.forEach((p) => this.scene.remove(p.mesh));
    this.projectiles = [];
    this.debris.forEach((d) => this.scene.remove(d.mesh));
    this.debris = [];
    this.bursts.forEach((b) => {
      this.scene.remove(b.points);
      try {
        b.points.geometry.dispose();
        (b.points.material as THREE.Material).dispose();
      } catch {
        // ignore shared disposal
      }
    });
    this.bursts = [];
  }

  private rebuildWorld(mapId: MapId = 'city') {
    if (this.cityGroup) {
      this.scene.remove(this.cityGroup);
    }
    this.decals.forEach((m) => {
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
    this.decals = [];

    this.disposables.forEach((d) => {
      try {
        d.dispose();
      } catch {
        // Ignore shared disposal safely
      }
    });
    this.disposables = [];

    if (this.severedHeadRig) {
      this.scene.remove(this.severedHeadRig.group);
      this.severedHeadRig.disposables.forEach((d) => {
        try {
          d.dispose();
        } catch {
          // ignore
        }
      });
      this.severedHeadRig = null;
    }

    const built =
      mapId === 'coast'
        ? buildCoastMap(this.textures)
        : mapId === 'sky'
          ? buildSkyCityMap(this.textures)
          : mapId === 'prison'
            ? buildPrisonMap(this.textures)
            : mapId === 'plane_incident'
              ? buildPlaneIncidentMap(this.textures)
              : buildCityDistrict(this.textures, this.isSoftwareGl);

    this.currentMap = mapId;
    this.cityGroup = built.group;
    this.colliders = built.colliders;
    this.walkables = built.walkables;
    this.lightAnchors = built.lightAnchors;
    this.zones = built.zones;
    this.vehicles = built.vehicles;
    this.destructibleGlass = built.destructibleGlass;
    this.utilityPoles = built.utilityPoles;
    this.dumpsters = built.dumpsters;
    this.wantedPosters = built.wantedPosters;
    this.hotelVex = built.hotelVex;
    this.houses = built.houses;
    this.birdPerches = built.birdPerches;
    this.barWinePos.copy(built.barWinePos);
    this.villaTablePos.copy(built.villaTablePos);
    this.npcSpawns = built.npcSpawns;
    this.disposables.push(...built.disposables);

    this.mapBounds = built.mapBounds;
    this.policeDeskPos = built.policeDeskPos ?? null;
    this.holdingCellPos = built.holdingCellPos ?? null;
    this.cellBailPos = built.cellBailPos ?? null;
    this.cellReleasePos = built.cellReleasePos ?? null;
    this.cellDoorMesh = built.cellDoorMesh ?? null;
    this.cellDoorColliderIndex = built.cellDoorColliderIndex ?? -1;
    this.airportDeskPos = built.airportDeskPos ?? null;
    this.planeBoardPos = built.planeBoardPos ?? null;
    this.supermarketCheckoutPos = built.supermarketCheckoutPos ?? null;
    this.extraMissions = built.extraMissions ?? [];
    this.trashStops = built.trashStops ?? [];
    for (const ts of this.trashStops) {
      if (this.trashCollectedIds.has(ts.id)) {
        ts.collected = true;
        ts.group.visible = false;
        ts.ringMesh.visible = false;
      }
    }
    for (const m of this.extraMissions) {
      const done =
        (m.id === 'bank_hack' && this.bankDataHacked) ||
        (m.id === 'airport_briefcase' && this.airportBriefcaseRecovered) ||
        (m.id === 'coast_smuggler' && this.coastPackageRecovered) ||
        (m.id === 'sky_relay' && this.skyRelayHacked);
      if (done) {
        m.completed = true;
        m.mesh.visible = false;
        m.ringMesh.visible = false;
      }
    }
    this.mapReturnPos = built.mapReturnPos ?? null;
    this.oceanShoreZ = built.oceanShoreZ ?? null;
    this.oceanWaterMesh = built.oceanWaterMesh ?? null;
    if (this.oceanWaterMesh) {
      const posAttr = this.oceanWaterMesh.geometry.attributes.position;
      this.oceanBaseY = new Float32Array(posAttr.count);
      for (let i = 0; i < posAttr.count; i++) {
        this.oceanBaseY[i] = posAttr.getY(i);
      }
    } else {
      this.oceanBaseY = null;
    }
    this.fallDeathY = built.fallDeathY ?? null;
    this.prisonStations = built.prisonStations ?? null;
    this.planeWalls = built.planeWalls ?? [];
    this.planeCabinExplodeGroup = built.planeCabinExplodeGroup ?? null;

    this.scene.add(this.cityGroup);
    this.spawnBirds();
    this.openHoldingCellDoor(true);
  }

  private openHoldingCellDoor(open: boolean) {
    if (this.cellDoorMesh) {
      this.cellDoorMesh.rotation.y = open ? -Math.PI * 0.48 : 0;
    }
    if (this.cellDoorColliderIndex >= 0 && this.colliders[this.cellDoorColliderIndex]) {
      this.colliders[this.cellDoorColliderIndex].height = open ? -1 : 3.2;
    }
  }

  public switchMap(mapId: MapId, spawnPos?: THREE.Vector3) {
    this.clearParticlesAndDebris();
    try {
      this.sound.setSupermarketMusic(false);
    } catch {
      // ignore audio error
    }

    this.activeVehicle = null;
    this.assassin.root.visible = true;
    this.ticketKioskOpen = false;
    this.policeMenuOpen = false;
    this.supermarketOpen = false;
    this.elevatorMenuOpen = false;
    this.hotelRoomMenuOpen = false;
    this.appearanceMenuOpen = false;
    this.weaponWheelOpen = false;
    this.lockpickMinigameOpen = false;
    this.phoneOpen = false;
    this.policeDispatch.active = false;
    this.policeDispatch.stage = 'idle';
    this.inHoldingCell = false;
    this.fallPeakY = 0;
    this.carjackCar = null;
    this.carjackNpc = null;
    this.carjackPulledOut = false;
    this.playerEuphoria = null;
    this.playerKnockdownRagdoll = false;
    this.playerLastHitVel.set(0, 0, 0);
    this.playerLastHitHeight = 1.2;
    this.fallEuphoriaPhase2Init = false;
    this.rolloverCar = null;
    this.rolloverBrakeTurnHold = 0;
    this.rolloverScrapeCooldown = 0;
    this.rolloverFixedCamLocked = false;
    this.pendingWastedAfterEjection = false;
    this.ejectedFlightTimer = 0;
    setAssassinCrashInjuries(this.assassin, false);

    this.rebuildWorld(mapId);
    if (mapId === 'prison') {
      if (this.currentOutfit !== 'prisoner') {
        this.prePrisonOutfit = this.currentOutfit;
      }
      this.currentOutfit = 'prisoner';
      applyAssassinOutfit(this.assassin, 'prisoner');
    } else if (this.currentOutfit === 'prisoner') {
      this.currentOutfit = this.prePrisonOutfit;
      applyAssassinOutfit(this.assassin, this.prePrisonOutfit);
    }
    this.spawnNpcs();

    if (mapId !== 'plane_incident' && this.companionsRoster.length > 0) {
      this.companionsRoster.forEach((c, idx) => {
        const offset = new THREE.Vector3(2.0 + idx * 1.4, 0, 1.5);
        const targetSpawn = (spawnPos ?? new THREE.Vector3(0, 0, 10)).clone().add(offset);
        this.spawnCompanionNpc(c.id, c.name, c.voiceName, targetSpawn);
      });
    }

    if (spawnPos) {
      this.playerPos.copy(spawnPos);
    } else if (mapId === 'coast') {
      this.playerPos.set(0, 0, -4);
      this.playerYaw = 0;
      this.camYaw = Math.PI;
    } else if (mapId === 'sky') {
      this.playerPos.set(0, 0, 8);
      this.playerYaw = Math.PI;
      this.camYaw = 0;
    } else if (mapId === 'prison') {
      this.playerPos.set(-72, 0, -34);
      this.playerYaw = Math.PI / 2;
      this.camYaw = -Math.PI / 2;
    } else if (mapId === 'plane_incident') {
      this.playerPos.set(0, 0, 12.2);
      this.playerYaw = Math.PI;
      this.camYaw = 0;
    } else {
      this.playerPos.set(144, 0.14, 10);
      this.playerYaw = -Math.PI / 2;
      this.camYaw = Math.PI / 2;
    }

    this.playerVelY = 0;
    this.fallPeakY = this.playerPos.y;
    this.assassin.root.position.copy(this.playerPos);
    this.assassin.root.rotation.y = this.playerYaw;
    this.updateDynamicLights();
    this.updateCamera(1.0);
    this.emitSnapshot();
  }

  private spawnBirds() {
    for (const b of this.birds) {
      this.scene.remove(b.root);
    }
    this.birdDisposables.forEach((d) => d.dispose());
    this.birdDisposables = [];
    this.birds = [];

    const bodyGeo = new THREE.BoxGeometry(0.14, 0.12, 0.28);
    const beakGeo = new THREE.ConeGeometry(0.035, 0.1, 5);
    beakGeo.rotateX(Math.PI / 2);
    const wingGeo = new THREE.BoxGeometry(0.24, 0.025, 0.14);
    const pigeonMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.72 });
    const gullMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65 });
    const beakMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 });
    this.birdDisposables.push(bodyGeo, beakGeo, wingGeo, pigeonMat, gullMat, beakMat);

    const makeBird = (pos: THREE.Vector3, isSkyBird: boolean, index: number): BirdEntity => {
      const root = new THREE.Group();
      const mat = isSkyBird ? gullMat : pigeonMat;
      const body = new THREE.Mesh(bodyGeo, mat);
      const beak = new THREE.Mesh(beakGeo, beakMat);
      beak.position.set(0, 0.02, 0.18);
      root.add(body, beak);

      const leftWingPivot = new THREE.Group();
      leftWingPivot.position.set(-0.06, 0.04, 0);
      const lw = new THREE.Mesh(wingGeo, mat);
      lw.position.set(-0.12, 0, 0);
      leftWingPivot.add(lw);

      const rightWingPivot = new THREE.Group();
      rightWingPivot.position.set(0.06, 0.04, 0);
      const rw = new THREE.Mesh(wingGeo, mat);
      rw.position.set(0.12, 0, 0);
      rightWingPivot.add(rw);

      root.add(leftWingPivot, rightWingPivot);
      root.position.copy(pos);
      root.rotation.y = index * 1.1;
      this.scene.add(root);

      return {
        root,
        leftWingPivot,
        rightWingPivot,
        perchPos: pos.clone(),
        position: pos.clone(),
        velocity: new THREE.Vector3(),
        state: isSkyBird ? 'gliding' : 'perched',
        flapPhase: index * 0.9,
        timer: 1 + (index % 4),
        isSkyBird,
        orbitAngle: index * 1.4,
        orbitRadius: 24 + (index % 4) * 14,
      };
    };

    this.birdPerches.forEach((p, idx) => {
      this.birds.push(makeBird(p.position, false, idx));
    });
    for (let s = 0; s < 4; s++) {
      const ang = (s / 4) * Math.PI * 2;
      this.birds.push(
        makeBird(
          new THREE.Vector3(Math.cos(ang) * 32, 18 + (s % 2) * 4, Math.sin(ang) * 32),
          true,
          20 + s,
        ),
      );
    }
  }

  private spawnNpcs() {
    for (const n of this.npcs) {
      this.scene.remove(n.rig.root);
      n.rig.disposables.forEach((d) => d.dispose());
    }
    this.npcs = [];

    const planePoliceSpawns: typeof this.npcSpawns =
      this.currentMap === 'plane_incident' && this.realismMode === 'new'
        ? [
            {
              id: 'officer_board_1',
              name: 'Officer Miller (LCPD)',
              role: 'marshal',
              health: 95,
              voiceName: 'Charon',
              waypoints: [
                new THREE.Vector3(-0.42, 0, -15.0),
                new THREE.Vector3(-0.42, 0, -4.5),
              ],
            },
            {
              id: 'officer_board_2',
              name: 'Officer Vance (LCPD)',
              role: 'marshal',
              health: 90,
              voiceName: 'Puck',
              waypoints: [
                new THREE.Vector3(0.42, 0, -15.8),
                new THREE.Vector3(0.45, 0, -6.2),
              ],
            },
          ]
        : this.npcSpawns;

    planePoliceSpawns.forEach((s, idx) => {
      const start = s.waypoints[0].clone();
      const nextWp = s.waypoints[1] ?? start;
      const initYaw =
        s.waypoints.length > 1
          ? Math.atan2(nextWp.x - start.x, nextWp.z - start.z)
          : 0;
      const isPlaneBoardOfficer =
        this.currentMap === 'plane_incident' && this.realismMode === 'new';
      const rig = createNpcRig(
        isPlaneBoardOfficer ? 'police' : s.role,
        this.textures,
        idx,
      );
      if (isPlaneBoardOfficer) {
        rig.weaponGroup.visible = true;
      }
      rig.root.position.copy(start);
      rig.root.rotation.y = initYaw;
      this.scene.add(rig.root);

      this.npcs.push({
        id: s.id,
        name: s.name,
        role: s.role,
        voiceName: s.voiceName,
        isIndoorStore: Boolean(s.isIndoorStore),
        storeClerkArchetype: s.storeClerkArchetype,
        isBoutiqueResident: Boolean(s.isBoutiqueResident),
        isPosterWorker: Boolean(s.isPosterWorker),
        rig,
        position: start,
        yaw: initYaw,
        health: s.health,
        maxHealth: s.health,
        alertState: 'neutral',
        alertTimer: 0,
        attackCooldown: 1.0,
        muzzleTimer: 0,
        waypoints: s.waypoints,
        waypointIndex: 1 % s.waypoints.length,
        lastKnownPlayerPos: null,
        speechCooldown: 2 + Math.random() * 6,
        walkPhase: Math.random() * Math.PI * 2,
        deathTimer: 0,
        ragdollSeed: Math.random() > 0.5 ? 1 : -1,
        ragdollFallDir: -1,
        ragdollVel: new THREE.Vector3(),
        suspicion: 0,
        callTimer: 0,
        targetPosterId: null,
        posterHangTimer: 0,
        isPoliceOfficer: isPlaneBoardOfficer ? true : undefined,
        isCompanion: false,
        wounds: {
          neck: false,
          torso: false,
          leftArm: false,
          rightArm: false,
          leftLeg: false,
          rightLeg: false,
        },
        severedArm: null,
        activeGrabZone: null,
        woundGrabTimer: 0,
        bleedRate: 0,
        bleedAccum: 0,
        bleedDecalAccum: 0,
        isThroatCollapsed: false,
        throatCollapseProgress: 0,
        witnessTriggered: false,
        witnessPhase: 'none',
        witnessPhaseTimer: 0,
        witnessFocusPos: null,
        disposed: false,
      });
    });
  }

  private spawnCompanionNpc(
    id: string,
    name: string,
    voiceName: 'Charon' | 'Puck' | 'Kore' | 'Zephyr',
    pos: THREE.Vector3,
  ) {
    const existing = this.npcs.find((n) => n.id === id && n.alertState !== 'eliminated');
    if (existing) {
      existing.isCompanion = true;
      existing.alertState = 'patrol';
      existing.disposed = false;
      existing.rig.root.visible = true;
      return existing;
    }
    const rig = createNpcRig('civilian', this.textures, 5);
    rig.root.position.copy(pos);
    this.scene.add(rig.root);
    const companion: NpcEntity = {
      id,
      name: `${name} (Ally)`,
      role: 'civilian',
      voiceName,
      isIndoorStore: false,
      isBoutiqueResident: false,
      isPosterWorker: false,
      rig,
      position: pos.clone(),
      yaw: 0,
      health: 120,
      maxHealth: 120,
      alertState: 'patrol',
      alertTimer: 0,
      attackCooldown: 0.6,
      muzzleTimer: 0,
      waypoints: [pos.clone()],
      waypointIndex: 0,
      lastKnownPlayerPos: null,
      speechCooldown: 4,
      walkPhase: 0,
      deathTimer: 0,
      ragdollSeed: 1,
      ragdollFallDir: -1,
      ragdollVel: new THREE.Vector3(),
      suspicion: 0,
      callTimer: 0,
      targetPosterId: null,
      posterHangTimer: 0,
      punchCooldown: 0.5,
      fightTimer: 0,
      isDynamicSpawn: true,
      isCompanion: true,
      disposed: false,
    };
    this.npcs.push(companion);
    return companion;
  }

  public setLanguage(lang: LanguageCode) {
    this.language = lang;
    this.sound.setLanguage(lang);
    this.emitSnapshot();
  }

  public startGame() {
    this.resetMission('playing');
    try {
      this.sound.startAmbience();
      void this.sound.prewarmVoices();
      this.sound.speak('assassin_intro', { force: true });
    } catch {
      // Do not allow audio errors to interrupt game start/restart
    }
    this.requestPointerLock();
  }

  public resetMission(nextPhase: GamePhase = 'playing') {
    try {
      this.phase = nextPhase;
      this.keys.clear();
      this.resetVirtualInputs();
      this.isMouseDragging = false;
      this.pointerLocked = false;
      this.cameraPreset = 'combat';
      this.snapshotTimer = 0;

      this.playerPos.set(0, 0, 44);
      this.playerVelY = 0;
      this.playerYaw = Math.PI;
      this.prevPlayerYaw = Math.PI;
      this.camYaw = 0;
      this.camPitch = 0.2;
      this.camera.fov = 58;
      this.camera.updateProjectionMatrix();
      this.health = 100;
      this.stamina = 100;
      this.wantedLevel = 0;
      this.equippedWeapon = 'blades';
      this.weaponWheelOpen = false;
      this.appearanceMenuOpen = false;
      this.activeCinematic = 'none';
      if (this.introBulletMesh) this.introBulletMesh.visible = false;
      this.cinematicTimer = 0;
      this.boutiqueGreetingDone = false;
      this.boutiqueStylistGreeted = false;
      this.wasInsideBoutique = false;
      this.postersTriggered = false;
      this.silenceNpc = null;
      this.silenceDumpster = null;
      this.silenceShotFired = false;
      this.silenceDumped = false;
      this.silenceLidClosed = false;
      this.lockpickMinigameOpen = false;
      this.lockpickTarget = null;
      this.lockpickCar = null;
      this.lockpickHouse = null;
      this.smashCar = null;
      this.smashWindowBroken = false;
      this.smashPainCried = false;
      this.carjackCar = null;
      this.carjackNpc = null;
      this.carjackPulledOut = false;
      this.hotelCheckinDone = false;
      this.hotelGreetingSpoken = false;
      this.hotelRoomMenuOpen = false;
      this.chosenHotelRoom = null;
      this.hotelHeistState = 'none';
      this.elevatorMenuOpen = false;
      this.elevatorRiding = false;
      this.elevatorCurrentY = 0.14;
      this.elevatorTargetY = 0.14;
      this.elevatorDoorProgress = 1;
      this.elevatorPhase = 'idle';

      this.currentMap = 'city';
      this.hasPlaneTicketTo = null;
      this.ticketKioskOpen = false;
      this.policeMenuOpen = false;
      this.supermarketOpen = false;
      try {
        this.sound.setSupermarketMusic(false);
      } catch {
        // ignore audio error
      }
      this.armor = 0;
      this.bankDataHacked = false;
      this.airportBriefcaseRecovered = false;
      this.coastPackageRecovered = false;
      this.skyRelayHacked = false;
      this.fallPeakY = 0;
      this.fallPlungeStreetY = 0;
      this.fallPlungeImpactX = 0;
      this.fallPlungeImpactZ = 0;
      this.fallPlungeIsCityHighDrop = false;
      this.fallGoreSpawned = false;
      this.arrestedFighters = [];
      this.companionsRoster = [];
      this.inHoldingCell = false;
      this.arrestedTargetWanted = 1;
      this.prisonNeeds = { hunger: 82, energy: 86, hygiene: 82, strength: 15 };
      this.prisonEscapeProgress = 0;
      this.planeIntegrity = 100;
      this.marshalThreatSpoken = false;
      this.oceanDumpNpc = null;
      this.oceanDumpSplashed = false;
      this.arrestedTransferDone = false;
      this.planeExploded = false;
      this.planeCameraFrozen = false;

      this.cash = 250;
      this.hasWine = false;
      this.wineDelivered = false;
      this.suitRewardClaimed = false;
      this.wineCinematicServed = false;
      this.wineDeliveryRewarded = false;
      this.drunkTimer = 0;
      this.inGameMinutes = 21 * 60 + 35;
      this.phoneOpen = false;
      this.watchedVideoIds.clear();
      this.revealedHouses.clear();
      this.robbedHouses.clear();
      this.trashCollectedIds.clear();
      this.oakDriveRecovered = false;
      this.peopleHelped = 0;
      this.helpedNpcIds.clear();
      this.poorCelebrateTimer.clear();
      this.consumableInventory = {
        energy_drink: 0,
        bento_meal: 0,
        medkit: 0,
        wine: 0,
      };
      this.equippedConsumable = null;
      this.refreshHandVisual();
      this.policeDispatch = {
        active: false,
        stage: 'idle',
        timer: 0,
        fighterIds: null,
        officerIds: [],
        cruiser: null,
        fightSpot: new THREE.Vector3(),
        sirenCooldown: 0,
      };
      this.currentOutfit = 'tactical';
      this.prePrisonOutfit = 'tactical';
      this.wantedOutfitId = 'tactical';
      applyAssassinOutfit(this.assassin, 'tactical');

      this.conversationActive = false;
      this.activeTalkNpcId = null;
      this.activeVehicle = null;
      this.isRagdoll = false;
      this.ragdollProgress = 0;
      this.deathReasonKey = null;
      this.playerEuphoria = null;
      this.playerKnockdownRagdoll = false;
      this.playerLastHitVel.set(0, 0, 0);
      this.playerLastHitHeight = 1.2;
      this.fallEuphoriaPhase2Init = false;
      this.rolloverCar = null;
      this.rolloverBrakeTurnHold = 0;
      this.rolloverScrapeCooldown = 0;
      this.rolloverFixedCamLocked = false;
      this.pendingWastedAfterEjection = false;
      this.ejectedFlightTimer = 0;
      setAssassinCrashInjuries(this.assassin, false);

      this.limbs = createDefaultLimbs();
      this.isRegenerating = false;
      this.activeRegenStage = 'none';
      this.lastPlayedRegenStage = 'none';
      this.attackAnim = 0;
      this.attackCombo = 0;
      this.attackCooldown = 0;
      this.playerFlinchTimer = 0;
      this.walkPhase = 0;
      this.footstepAccum = 0;
      this.crouchToggled = false;
      this.elapsedSeconds = 0;
      this.kunaiCooldown = 0;
      this.weather = 'sunny';
      this.weatherTimer = 0;
      this.applyWeatherImmediate('sunny');

      this.clearParticlesAndDebris();
      this.rebuildWorld('city');

      this.assassin.root.visible = true;
      this.assassin.root.scale.set(1, 1, 1);
      this.assassin.root.position.copy(this.playerPos);
      this.assassin.root.rotation.set(0, this.playerYaw, 0);
      this.assassin.pelvis.position.set(0, 0.94, 0);
      this.assassin.pelvis.rotation.set(0, 0, 0);
      this.assassin.waistPivot.rotation.set(0, 0, 0);
      this.assassin.torsoPivot.rotation.set(0, 0, 0);
      this.assassin.chestPivot.rotation.set(0, 0, 0);
      this.assassin.neckPivot.rotation.set(0, 0, 0);
      this.assassin.headPivot.rotation.set(0, 0, 0);
      setAssassinWeaponVisual(this.assassin, this.equippedWeapon);

      LIMB_IDS.forEach((id) => {
        if (id !== 'torso') {
          const rigLimb = this.assassin.limbs[id];
          rigLimb.pivot.rotation.set(0, 0, 0);
          rigLimb.lowerPivot.rotation.set(0, 0, 0);
          rigLimb.growthRoot.rotation.set(0, 0, 0);
          rigLimb.growthRoot.scale.set(1, 1, 1);
        }
        applyAnatomicalState(this.assassin, id, this.limbs[id], 0);
      });
      for (const panel of this.assassin.clothPanels) {
        panel.angleX = 0.14;
        panel.velX = 0;
        panel.angleZ = panel.side * 0.08;
        panel.velZ = 0;
        panel.pivot.rotation.set(-0.14, 0, panel.side * 0.08);
      }

      this.spawnNpcs();
      this.updateCamera(1.0);
    } finally {
      this.emitSnapshot();
    }
  }

  public requestPointerLock() {
    try {
      if (
        this.phase === 'playing' &&
        !this.weaponWheelOpen &&
        !this.appearanceMenuOpen &&
        !this.lockpickMinigameOpen &&
        !this.hotelRoomMenuOpen &&
        !this.elevatorMenuOpen &&
        !this.ticketKioskOpen &&
        !this.policeMenuOpen &&
        !this.supermarketOpen &&
        !this.phoneOpen &&
        this.activeCinematic === 'none' &&
        !this.conversationActive &&
        document.pointerLockElement !== this.renderer.domElement
      ) {
        this.renderer.domElement.requestPointerLock?.();
      }
    } catch {
      // Fallback drag-look works automatically
    }
  }

  public setCameraPreset(preset: CameraPreset) {
    this.cameraPreset = preset;
    this.emitSnapshot();
  }

  public cycleWeather() {
    const idx = WEATHER_ORDER.indexOf(this.weather);
    const next = WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length];
    this.setWeather(next);
  }

  public setWeather(next: WeatherType) {
    if (next === this.weather) return;
    this.weather = next;
    this.weatherTimer = 0;
    this.sound.setWeatherAmbience(next);
    this.sound.playWeatherTransition(next);

    let closest: NpcEntity | null = null;
    let bestD = 26;
    for (const npc of this.npcs) {
      if (
        npc.alertState === 'eliminated' ||
        npc.alertState === 'combat' ||
        npc.alertState === 'fleeing'
      ) {
        continue;
      }
      const d = npc.position.distanceTo(this.playerPos);
      if (d < bestD) {
        bestD = d;
        closest = npc;
      }
    }
    if (closest) {
      if (next === 'rain' && closest.role === 'civilian') {
        this.speakNpc(closest, 'civ_weather_rain');
      } else if (next === 'fog' && (closest.role === 'guard' || closest.role === 'heavy')) {
        this.speakNpc(closest, 'guard_weather_fog');
      } else if (next === 'sunny') {
        this.speakNpc(
          closest,
          closest.role === 'civilian' ? 'civ_weather_sunny' : 'guard_weather_sunny',
        );
      }
      closest.speechCooldown = 10;
    }
    this.emitSnapshot();
  }

  private applyWeatherImmediate(weather: WeatherType) {
    const cfg = WEATHER_CONFIGS[weather];
    (this.scene.background as THREE.Color).setHex(cfg.skyHex);
    this.fogExp.color.setHex(cfg.fogHex);
    this.fogExp.density = cfg.fogDensity;
    this.hemiLight.color.setHex(cfg.hemiSkyHex);
    this.hemiLight.groundColor.setHex(cfg.hemiGroundHex);
    this.hemiLight.intensity = cfg.hemiIntensity;
    this.keyLight.color.setHex(cfg.keyHex);
    this.keyLight.intensity = cfg.keyIntensity;
    this.rimLight.color.setHex(cfg.rimHex);
    this.rimLight.intensity = cfg.rimIntensity;
    this.renderer.toneMappingExposure = cfg.exposure;
    this.rainMat.opacity = cfg.rainOpacity;
    this.rainPoints.visible = cfg.rainOpacity > 0.015;
    this.currentRainSpeed = cfg.rainSpeed;
    this.sound?.setWeatherAmbience(weather);
  }

  private updateWeather(dt: number) {
    if (this.phase === 'playing' && !this.isRagdoll) {
      this.weatherTimer += dt;
      if (this.weatherTimer >= WEATHER_CYCLE_SECONDS) {
        this.cycleWeather();
      }
    }
    const cfg = WEATHER_CONFIGS[this.weather];
    const alpha = 1 - Math.exp(-1.15 * dt);

    _skyTargetColor.setHex(cfg.skyHex);
    (this.scene.background as THREE.Color).lerp(_skyTargetColor, alpha);

    _fogTargetColor.setHex(cfg.fogHex);
    this.fogExp.color.lerp(_fogTargetColor, alpha);
    this.fogExp.density = THREE.MathUtils.lerp(
      this.fogExp.density,
      cfg.fogDensity,
      alpha,
    );

    _hemiSkyTarget.setHex(cfg.hemiSkyHex);
    _hemiGroundTarget.setHex(cfg.hemiGroundHex);
    this.hemiLight.color.lerp(_hemiSkyTarget, alpha);
    this.hemiLight.groundColor.lerp(_hemiGroundTarget, alpha);
    this.hemiLight.intensity = THREE.MathUtils.lerp(
      this.hemiLight.intensity,
      cfg.hemiIntensity,
      alpha,
    );

    _keyTargetColor.setHex(cfg.keyHex);
    this.keyLight.color.lerp(_keyTargetColor, alpha);
    this.keyLight.intensity = THREE.MathUtils.lerp(
      this.keyLight.intensity,
      cfg.keyIntensity,
      alpha,
    );

    _rimTargetColor.setHex(cfg.rimHex);
    this.rimLight.color.lerp(_rimTargetColor, alpha);
    this.rimLight.intensity = THREE.MathUtils.lerp(
      this.rimLight.intensity,
      cfg.rimIntensity,
      alpha,
    );

    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(
      this.renderer.toneMappingExposure,
      cfg.exposure,
      alpha,
    );

    this.rainMat.opacity = THREE.MathUtils.lerp(
      this.rainMat.opacity,
      cfg.rainOpacity,
      alpha,
    );
    this.currentRainSpeed = THREE.MathUtils.lerp(
      this.currentRainSpeed,
      cfg.rainSpeed,
      alpha,
    );
    this.rainPoints.visible = this.rainMat.opacity > 0.015;
  }

  private isPositionSheltered(pos: THREE.Vector3): boolean {
    for (const z of this.zones) {
      if (
        z.name.includes('(Interior)') &&
        pos.x >= z.minX &&
        pos.x <= z.maxX &&
        pos.z >= z.minZ &&
        pos.z <= z.maxZ
      ) {
        return true;
      }
    }
    return false;
  }

  private getNearestShelterPoint(pos: THREE.Vector3): THREE.Vector3 {
    let best = SHELTER_ANCHORS[0];
    let bestSq = Infinity;
    for (const s of SHELTER_ANCHORS) {
      const dx = s.x - pos.x;
      const dz = s.z - pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = s;
      }
    }
    return best;
  }

  private refreshHandVisual() {
    setAssassinWeaponVisual(
      this.assassin,
      this.equippedWeapon,
      this.equippedConsumable,
    );
  }

  public setPlayMode(mode: PlayMode, roomCode?: string) {
    this.playMode = mode;
    if (typeof roomCode === 'string') {
      const clean = roomCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 16);
      if (clean) this.mpRoomCode = clean;
    }
    if (mode === 'multi') {
      this.connectMultiplayer();
    } else {
      this.disconnectMultiplayer();
    }
    this.emitSnapshot();
  }

  public setRealismMode(mode: RealismMode) {
    this.realismMode = mode;
    if (mode === 'classic') {
      this.playerFlinchTimer = 0;
      const a = this.assassin;
      a.pelvis.position.x = 0;
      a.pelvis.rotation.set(0, 0, 0);
      a.waistPivot.rotation.set(0, 0, 0);
      a.chestPivot.rotation.set(0, 0, 0);
      a.neckPivot.rotation.set(0, 0, 0);
      a.headPivot.rotation.set(0, 0, 0);
      a.torsoPivot.rotation.y = 0;
      for (const id of ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const) {
        a.limbs[id].lowerPivot.rotation.set(0, 0, 0);
        a.limbs[id].distalPivot.rotation.set(0, 0, 0);
      }
      for (const npc of this.npcs) {
        npc.rig.bodyPivot.rotation.set(0, 0, 0);
        npc.rig.bodyPivot.position.x = 0;
        npc.rig.spinePivot.rotation.set(0, 0, 0);
        npc.rig.neckPivot.rotation.set(0, 0, 0);
        npc.rig.head.rotation.set(0, 0, 0);
        npc.rig.leftKnee.rotation.set(0, 0, 0);
        npc.rig.rightKnee.rotation.set(0, 0, 0);
        npc.rig.leftWrist.rotation.set(0, 0, 0);
        npc.rig.rightWrist.rotation.set(0, 0, 0);
        npc.rig.leftAnkle.rotation.set(0, 0, 0);
        npc.rig.rightAnkle.rotation.set(0, 0, 0);
        npc.chatPartnerId = null;
        npc.chatTimer = 0;
        npc.dodgeTimer = 0;
        npc.knockdownTimer = 0;
        npc.hitFlinchTimer = 0;
        if (npc.alertState === 'surrender') {
          npc.alertState = 'patrol';
          npc.surrenderTimer = 0;
        }
      }
    }
    this.emitSnapshot();
  }

  private connectMultiplayer() {
    this.disconnectMultiplayer();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${window.location.host}/ws`;
    this.mpStatus = 'connecting';
    this.mpConnectedPlayers = 1;
    try {
      const ws = new WebSocket(url);
      this.ws = ws;
      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.mpStatus = 'connected';
        ws.send(
          JSON.stringify({
            type: 'join',
            room: this.mpRoomCode,
            name: `Agent-${Math.floor(100 + Math.random() * 899)}`,
            mapId: this.currentMap,
            x: this.playerPos.x,
            y: this.playerPos.y,
            z: this.playerPos.z,
            yaw: this.playerYaw,
            outfit: this.currentOutfit,
            weapon: this.equippedWeapon,
            consumable: this.equippedConsumable,
            inVehicle: Boolean(this.activeVehicle),
            vehicleVariant: this.activeVehicle?.variant ?? null,
          }),
        );
        this.emitSnapshot();
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
          if (msg.type === 'welcome') {
            this.localClientId = String(msg.clientId ?? '');
            this.mpConnectedPlayers = Number(msg.count ?? 1);
            const list = (msg.players as RemotePlayerStatePayload[]) ?? [];
            for (const p of list) {
              if (p.id && p.id !== this.localClientId) {
                this.upsertRemotePlayer(p);
              }
            }
            const trashList = (msg.collectedTrash as string[]) ?? [];
            for (const tid of trashList) {
              this.trashCollectedIds.add(tid);
              const ts = this.trashStops.find((s) => s.id === tid);
              if (ts) {
                ts.collected = true;
                ts.group.visible = false;
                ts.ringMesh.visible = false;
              }
            }
            this.emitSnapshot();
          } else if (msg.type === 'player:joined' || msg.type === 'player:state') {
            const p = msg.player as RemotePlayerStatePayload | undefined;
            if (p && p.id && p.id !== this.localClientId) {
              this.upsertRemotePlayer(p);
            }
            if (typeof msg.count === 'number') {
              this.mpConnectedPlayers = msg.count;
            }
            this.emitSnapshot();
          } else if (msg.type === 'player:left') {
            const id = String(msg.clientId ?? '');
            this.removeRemotePlayer(id);
            this.emitSnapshot();
          } else if (msg.type === 'room:count') {
            this.mpConnectedPlayers = Number(msg.count ?? 1);
            this.emitSnapshot();
          } else if (msg.type === 'trash:collected') {
            const tid = String(msg.trashId ?? '');
            if (tid) {
              this.trashCollectedIds.add(tid);
              const ts = this.trashStops.find((s) => s.id === tid);
              if (ts) {
                ts.collected = true;
                ts.group.visible = false;
                ts.ringMesh.visible = false;
              }
              this.emitSnapshot();
            }
          }
        } catch {
          // Ignore malformed WS message
        }
      };
      ws.onclose = () => {
        if (this.ws === ws) {
          this.ws = null;
          this.mpStatus = 'offline';
          this.mpConnectedPlayers = 1;
          this.clearAllRemotePlayers();
          this.emitSnapshot();
        }
      };
      ws.onerror = () => {
        if (this.ws === ws) {
          this.mpStatus = 'offline';
          this.emitSnapshot();
        }
      };
    } catch {
      this.mpStatus = 'offline';
      this.emitSnapshot();
    }
  }

  private disconnectMultiplayer() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.localClientId = null;
    this.mpStatus = 'offline';
    this.mpConnectedPlayers = 1;
    this.clearAllRemotePlayers();
  }

  private upsertRemotePlayer(p: RemotePlayerStatePayload) {
    let rec = this.remotePlayers.get(p.id);
    if (!rec) {
      const rig = createAssassinRig(this.textures);
      rig.root.position.set(p.x, p.y, p.z);
      rig.root.rotation.y = p.yaw;
      this.scene.add(rig.root);

      const carGroup = new THREE.Group();
      const carBodyMat = new THREE.MeshStandardMaterial({
        color: p.vehicleVariant === 'garbage_truck' ? 0x15803d : 0x334155,
        roughness: 0.45,
        metalness: 0.55,
      });
      const chassisGeo = new THREE.BoxGeometry(2.05, 1.05, 4.4);
      const chassis = new THREE.Mesh(chassisGeo, carBodyMat);
      chassis.position.y = 0.72;
      const cabGeo = new THREE.BoxGeometry(1.85, 0.75, 1.9);
      const cabMat = new THREE.MeshStandardMaterial({
        color: 0x0f172a,
        roughness: 0.35,
      });
      const cab = new THREE.Mesh(cabGeo, cabMat);
      cab.position.set(0, 1.48, 0.15);
      carGroup.add(chassis, cab);
      carGroup.visible = false;
      this.scene.add(carGroup);

      rec = {
        id: p.id,
        name: p.name,
        rig,
        carGroup,
        carBodyMat,
        carDisposables: [chassisGeo, carBodyMat, cabGeo, cabMat],
        targetPos: new THREE.Vector3(p.x, p.y, p.z),
        pos: new THREE.Vector3(p.x, p.y, p.z),
        targetYaw: p.yaw,
        yaw: p.yaw,
        mapId: p.mapId,
        outfit: (p.outfit as OutfitId) || 'tactical',
        weapon: (p.weapon as WeaponId) || 'blades',
        consumable: (p.consumable as ConsumableItemId | null) ?? null,
        inVehicle: p.inVehicle,
        vehicleVariant: p.vehicleVariant,
        crouching: p.crouching,
        moving: p.moving,
        walkPhase: 0,
      };
      applyAssassinOutfit(rig, rec.outfit);
      setAssassinWeaponVisual(rig, rec.weapon, rec.consumable);
      this.remotePlayers.set(p.id, rec);
    }

    rec.targetPos.set(p.x, p.y, p.z);
    rec.targetYaw = p.yaw;
    rec.mapId = p.mapId;
    rec.crouching = p.crouching;
    rec.moving = p.moving;
    rec.inVehicle = p.inVehicle;
    rec.vehicleVariant = p.vehicleVariant;

    const nextOutfit = (p.outfit as OutfitId) || 'tactical';
    if (nextOutfit !== rec.outfit) {
      rec.outfit = nextOutfit;
      applyAssassinOutfit(rec.rig, nextOutfit);
    }
    const nextWeapon = (p.weapon as WeaponId) || 'blades';
    const nextCons = (p.consumable as ConsumableItemId | null) ?? null;
    if (nextWeapon !== rec.weapon || nextCons !== rec.consumable) {
      rec.weapon = nextWeapon;
      rec.consumable = nextCons;
      setAssassinWeaponVisual(rec.rig, nextWeapon, nextCons);
    }
    rec.carBodyMat.color.setHex(
      p.vehicleVariant === 'garbage_truck' ? 0x15803d : 0x334155,
    );
  }

  private removeRemotePlayer(id: string) {
    const rec = this.remotePlayers.get(id);
    if (!rec) return;
    this.scene.remove(rec.rig.root);
    this.scene.remove(rec.carGroup);
    rec.rig.disposables.forEach((d) => d.dispose());
    rec.carDisposables.forEach((d) => d.dispose());
    this.remotePlayers.delete(id);
  }

  private clearAllRemotePlayers() {
    for (const id of Array.from(this.remotePlayers.keys())) {
      this.removeRemotePlayer(id);
    }
  }

  private updateRemotePlayers(dt: number) {
    if (this.playMode === 'multi' && this.ws && this.mpStatus === 'connected' && this.phase === 'playing') {
      this.mpSendAccum += dt;
      if (this.mpSendAccum >= 0.066) {
        this.mpSendAccum = 0;
        const moving =
          this.keys.has('KeyW') ||
          this.keys.has('KeyA') ||
          this.keys.has('KeyS') ||
          this.keys.has('KeyD') ||
          Math.abs(this.virtualMoveX) > 0.08 ||
          Math.abs(this.virtualMoveZ) > 0.08;
        this.ws.send(
          JSON.stringify({
            type: 'state',
            mapId: this.currentMap,
            x: this.playerPos.x,
            y: this.playerPos.y,
            z: this.playerPos.z,
            yaw: this.activeVehicle ? this.activeVehicle.yaw : this.playerYaw,
            outfit: this.currentOutfit,
            weapon: this.equippedWeapon,
            consumable: this.equippedConsumable,
            inVehicle: Boolean(this.activeVehicle),
            vehicleVariant: this.activeVehicle?.variant ?? null,
            speed: this.activeVehicle ? this.activeVehicle.speed : 0,
            crouching: this.crouchToggled,
            moving,
          }),
        );
      }
    }

    for (const rec of this.remotePlayers.values()) {
      const sameMap = rec.mapId === this.currentMap;
      if (!sameMap) {
        rec.rig.root.visible = false;
        rec.carGroup.visible = false;
        continue;
      }
      rec.pos.lerp(rec.targetPos, Math.min(1, dt * 14));
      rec.yaw = this.dampAngle(rec.yaw, rec.targetYaw, 14, dt);

      if (rec.inVehicle) {
        rec.rig.root.visible = false;
        rec.carGroup.visible = true;
        rec.carGroup.position.copy(rec.pos);
        rec.carGroup.rotation.y = rec.yaw;
      } else {
        rec.carGroup.visible = false;
        rec.rig.root.visible = true;
        rec.rig.root.position.copy(rec.pos);
        rec.rig.root.rotation.y = rec.yaw;
        if (rec.moving) {
          rec.walkPhase += dt * 9;
          const s = Math.sin(rec.walkPhase) * 0.55;
          rec.rig.limbs.leftLeg.pivot.rotation.x = s;
          rec.rig.limbs.rightLeg.pivot.rotation.x = -s;
          rec.rig.limbs.leftArm.pivot.rotation.x = -s * 0.7;
          rec.rig.limbs.rightArm.pivot.rotation.x = s * 0.7;
        } else {
          rec.rig.limbs.leftLeg.pivot.rotation.x = 0;
          rec.rig.limbs.rightLeg.pivot.rotation.x = 0;
          rec.rig.limbs.leftArm.pivot.rotation.x = 0;
          rec.rig.limbs.rightArm.pivot.rotation.x = rec.consumable ? -0.65 : 0;
        }
      }
    }
  }

  public setWeapon(weapon: WeaponId) {
    this.equippedWeapon = weapon;
    this.equippedConsumable = null;
    this.refreshHandVisual();
    if (this.weaponWheelOpen) {
      this.weaponWheelOpen = false;
      this.sound.playSlowMo(false);
    }
    if (weapon === 'phone') {
      this.togglePhone(true);
      return;
    }
    this.requestPointerLock();
    this.emitSnapshot();
  }

  public equipConsumable(itemId: ConsumableItemId | null) {
    if (this.phase !== 'playing' || this.isRagdoll) return;
    if (!itemId || this.consumableInventory[itemId] <= 0) {
      this.equippedConsumable = null;
    } else {
      this.equippedConsumable = itemId;
    }
    this.refreshHandVisual();
    this.emitSnapshot();
  }

  public consumeEquippedItem() {
    if (this.phase !== 'playing' || this.isRagdoll) return;
    let target: ConsumableItemId | null =
      this.equippedConsumable && this.consumableInventory[this.equippedConsumable] > 0
        ? this.equippedConsumable
        : null;
    if (!target) {
      const order: ConsumableItemId[] = ['wine', 'energy_drink', 'bento_meal', 'medkit'];
      for (const id of order) {
        if (this.consumableInventory[id] > 0) {
          target = id;
          break;
        }
      }
    }
    if (!target) {
      if (this.hasWine) {
        this.drinkWine();
      }
      return;
    }

    if (target === 'wine') {
      this.consumableInventory.wine = Math.max(0, this.consumableInventory.wine - 1);
      this.hasWine = this.consumableInventory.wine > 0;
      if (this.consumableInventory.wine === 0 && this.equippedConsumable === 'wine') {
        this.equippedConsumable = null;
      }
      this.health = Math.min(this.maxHealth, this.health + 45);
      this.stamina = 100;
      this.drunkTimer = 18;
      this.sound.playWinePour();
      this.sound.speak('assassin_drink_wine', { force: true });
      this.spawnBurst(
        this.playerPos.clone().add(new THREE.Vector3(0, 1.35, 0)),
        0x991b1b,
        18,
        2.6,
      );
      this.refreshHandVisual();
      this.emitSnapshot();
      return;
    }

    this.consumableInventory[target] = Math.max(0, this.consumableInventory[target] - 1);
    if (this.consumableInventory[target] === 0 && this.equippedConsumable === target) {
      this.equippedConsumable = null;
    }

    if (target === 'energy_drink') {
      this.stamina = 100;
      this.health = Math.min(this.maxHealth, this.health + 18);
      this.spawnBurst(this.playerPos.clone().add(new THREE.Vector3(0, 1.3, 0)), 0x0ea5e9, 14, 2.2);
    } else if (target === 'bento_meal') {
      this.health = Math.min(this.maxHealth, this.health + 48);
      this.stamina = Math.min(100, this.stamina + 40);
      this.spawnBurst(this.playerPos.clone().add(new THREE.Vector3(0, 1.3, 0)), 0xf59e0b, 16, 2.2);
    } else if (target === 'medkit') {
      this.health = this.maxHealth;
      LIMB_IDS.forEach((id) => {
        this.limbs[id] = { condition: 'intact', regenProgress: 0, stage: 'none' };
        applyAnatomicalState(this.assassin, id, this.limbs[id], this.totalTime);
      });
      this.spawnBurst(this.playerPos.clone().add(new THREE.Vector3(0, 1.3, 0)), 0x10b981, 18, 2.4);
    }

    this.sound.playConsumeItem();
    this.sound.speak('consume_item', { force: true });
    this.refreshHandVisual();
    this.emitSnapshot();
  }

  public togglePhone(force?: boolean) {
    if (
      this.phase !== 'playing' ||
      this.isRagdoll ||
      this.conversationActive ||
      this.activeCinematic !== 'none'
    ) {
      return;
    }
    const next = force !== undefined ? force : !this.phoneOpen;
    if (next === this.phoneOpen) return;
    this.phoneOpen = next;
    this.keys.clear();
    this.sound.playPhoneClick();
    if (next) {
      this.weaponWheelOpen = false;
      this.appearanceMenuOpen = false;
      this.hotelRoomMenuOpen = false;
      this.elevatorMenuOpen = false;
      this.equippedWeapon = 'phone';
      this.equippedConsumable = null;
      this.refreshHandVisual();
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } else {
      if (this.equippedWeapon === 'phone') {
        this.equippedWeapon = 'unarmed';
        this.refreshHandVisual();
      }
      this.requestPointerLock();
    }
    this.emitSnapshot();
  }

  public watchPhoneVideo(videoId: string) {
    this.watchedVideoIds.add(videoId);
    this.sound.playPhoneClick();
    if (videoId === 'vid_maple') this.revealedHouses.add('house_maple');
    else if (videoId === 'vid_cedar') this.revealedHouses.add('house_cedar');
    else if (videoId === 'vid_oak') this.revealedHouses.add('house_oak');
    this.emitSnapshot();
  }

  public drinkWine() {
    if (this.consumableInventory.wine > 0) {
      this.equippedConsumable = 'wine';
      this.consumeEquippedItem();
      return;
    }
    if (!this.hasWine || this.phase !== 'playing' || this.isRagdoll) return;
    this.hasWine = false;
    this.health = Math.min(this.maxHealth, this.health + 45);
    this.stamina = 100;
    this.drunkTimer = 18;
    this.sound.playWinePour();
    this.sound.speak('assassin_drink_wine', { force: true });
    this.spawnBurst(
      this.playerPos.clone().add(new THREE.Vector3(0, 1.35, 0)),
      0x991b1b,
      18,
      2.6,
    );
    this.refreshHandVisual();
    this.emitSnapshot();
  }

  public useHotelElevator(floor: HotelFloor) {
    if (this.phase !== 'playing' || this.isRagdoll || this.elevatorRiding) return;
    this.elevatorMenuOpen = false;
    const targetY = this.hotelVex.floorY[floor - 1] ?? 0.14;
    if (Math.abs(targetY - this.elevatorCurrentY) < 0.15) {
      this.requestPointerLock();
      this.emitSnapshot();
      return;
    }
    this.elevatorTargetY = targetY;
    this.elevatorRiding = true;
    this.elevatorPhase = 'closing';
    this.playerPos.set(
      this.hotelVex.elevatorPos.x,
      this.elevatorCurrentY,
      this.hotelVex.elevatorPos.z,
    );
    this.playerVelY = 0;
    this.keys.clear();
    const estDur = Math.max(0.9, Math.abs(targetY - this.elevatorCurrentY) / 5.2);
    this.sound.playElevatorRideHum(estDur);
    this.requestPointerLock();
    this.emitSnapshot();
  }

  public closeElevatorMenu() {
    if (!this.elevatorMenuOpen) return;
    this.elevatorMenuOpen = false;
    this.requestPointerLock();
    this.emitSnapshot();
  }

  public closeTicketKiosk() {
    if (!this.ticketKioskOpen) return;
    this.ticketKioskOpen = false;
    this.requestPointerLock();
    this.emitSnapshot();
  }

  public buyPlaneTicket(dest: 'coast' | 'sky') {
    const cost = dest === 'coast' ? 250 : 400;
    if (this.cash < cost) return;
    this.cash -= cost;
    this.hasPlaneTicketTo = dest;
    this.ticketKioskOpen = false;
    this.sound.playCoinChime();
    this.sound.speak('airport_ticket', { force: true });
    this.requestPointerLock();
    this.emitSnapshot();
  }

  public closePoliceMenu() {
    if (!this.policeMenuOpen) return;
    this.policeMenuOpen = false;
    this.requestPointerLock();
    this.emitSnapshot();
  }

  public closeSupermarket() {
    if (!this.supermarketOpen) return;
    this.supermarketOpen = false;
    this.requestPointerLock();
    this.emitSnapshot();
  }

  public buySupermarketItem(itemId: ShopItemId) {
    if (this.phase !== 'playing' || this.isRagdoll) return;
    const item = UI_STRINGS[this.language].supermarketItems[itemId];
    if (!item || this.cash < item.price) return;
    this.cash -= item.price;

    if (itemId === 'energy_drink' || itemId === 'bento_meal' || itemId === 'medkit') {
      this.consumableInventory[itemId] += 1;
      this.equippedConsumable = itemId;
      this.refreshHandVisual();
    } else if (itemId === 'kevlar_vest') {
      this.armor = 100;
    } else if (itemId === 'ammo_lockpick') {
      this.kunaiCooldown = 0;
      this.equippedWeapon = 'lockpick';
      this.equippedConsumable = null;
      this.refreshHandVisual();
    }

    this.sound.playCashRegister();
    this.sound.speak('shop_buy_thanks', { force: true });
    this.spawnBurst(
      this.playerPos.clone().add(new THREE.Vector3(0, 1.25, 0)),
      0x10b981,
      14,
      2.2,
    );
    this.emitSnapshot();
  }

  public payFighterBail(fighterId: string) {
    const idx = this.arrestedFighters.findIndex((f) => f.id === fighterId);
    if (idx < 0) return;
    const fighter = this.arrestedFighters[idx];
    if (this.cash < fighter.bailCost) return;
    this.cash -= fighter.bailCost;
    this.arrestedFighters.splice(idx, 1);

    const compId = `ally_${fighter.id}`;
    const namesVoice: 'Charon' | 'Puck' = 'Puck';
    this.companionsRoster.push({ id: compId, name: fighter.name, voiceName: namesVoice });
    const spawnPos = this.playerPos.clone().add(new THREE.Vector3(1.8, 0, 1.4));
    const ally = this.spawnCompanionNpc(compId, fighter.name, namesVoice, spawnPos);
    this.sound.playCoinChime();
    this.speakNpc(ally, 'bail_companion_thanks');
    this.spawnBurst(spawnPos.clone().add(new THREE.Vector3(0, 1.2, 0)), 0x10b981, 18, 2.8);
    this.emitSnapshot();
  }

  public surrenderToPolice() {
    if (
      this.phase !== 'playing' ||
      this.isRagdoll ||
      this.wantedLevel < 1 ||
      this.currentMap === 'prison' ||
      this.currentMap === 'plane_incident' ||
      this.inHoldingCell ||
      this.activeCinematic !== 'none'
    ) {
      return;
    }
    this.arrestPlayer();
  }

  private arrestPlayer() {
    if (this.activeCinematic === 'arrested_transfer' || this.inHoldingCell) return;
    if (this.activeVehicle) {
      this.activeVehicle.speed = 0;
      this.activeVehicle = null;
      this.assassin.root.visible = true;
    }
    this.arrestedTargetWanted = Math.max(1, this.wantedLevel);
    this.arrestedTransferDone = false;
    this.activeCinematic = 'arrested_transfer';
    this.cinematicTimer = 0;
    this.keys.clear();
    this.weaponWheelOpen = false;
    this.appearanceMenuOpen = false;
    this.policeMenuOpen = false;
    this.ticketKioskOpen = false;
    this.sound.playPoliceSiren();
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.emitSnapshot();
  }

  public payHoldingCellBail() {
    if (!this.inHoldingCell) return;
    const cost = Math.min(this.cash, this.holdingCellBail);
    this.cash -= cost;
    this.inHoldingCell = false;
    this.wantedLevel = 0;
    this.openHoldingCellDoor(true);
    if (this.cellReleasePos) {
      this.playerPos.copy(this.cellReleasePos);
      this.assassin.root.position.copy(this.playerPos);
    }
    this.sound.playCoinChime();
    for (const n of this.npcs) {
      if (n.role === 'police' && n.alertState === 'combat') {
        n.alertState = 'patrol';
      }
    }
    this.emitSnapshot();
  }

  public setOutfit(outfit: OutfitId) {
    if (this.phase !== 'playing' || this.isRagdoll) return;
    this.currentOutfit = outfit;
    applyAssassinOutfit(this.assassin, outfit);
    this.sound.playOutfitSwap();
    this.spawnBurst(
      this.playerPos.clone().add(new THREE.Vector3(0, 1.25, 0)),
      0x38bdf8,
      16,
      2.2,
    );

    // Changing into a fresh disguise lets the player blend back in
    this.wantedLevel = 0;
    for (const npc of this.npcs) {
      if (npc.alertState === 'eliminated') continue;
      npc.suspicion = 0;
      npc.callTimer = 0;
      npc.rig.phoneMesh.visible = false;
      if (
        npc.alertState === 'staring' ||
        npc.alertState === 'calling_police' ||
        npc.alertState === 'suspicious'
      ) {
        npc.alertState = 'patrol';
      }
    }
    this.emitSnapshot();
  }

  public toggleAppearanceMenu(force?: boolean) {
    if (
      this.phase !== 'playing' ||
      this.isRagdoll ||
      this.conversationActive ||
      this.lockpickMinigameOpen
    ) {
      return;
    }
    const next = force !== undefined ? force : !this.appearanceMenuOpen;
    if (next === this.appearanceMenuOpen) return;
    this.appearanceMenuOpen = next;
    this.keys.clear();
    if (next) {
      this.weaponWheelOpen = false;
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } else {
      this.requestPointerLock();
    }
    this.emitSnapshot();
  }

  public toggleWeaponWheel(force?: boolean) {
    if (
      this.phase !== 'playing' ||
      this.isRagdoll ||
      this.conversationActive ||
      this.appearanceMenuOpen ||
      this.lockpickMinigameOpen ||
      this.activeCinematic !== 'none'
    ) {
      return;
    }
    const next = force !== undefined ? force : !this.weaponWheelOpen;
    if (next === this.weaponWheelOpen) return;
    this.weaponWheelOpen = next;
    this.sound.playSlowMo(next);
    if (next && document.pointerLockElement) {
      document.exitPointerLock?.();
    } else if (!next) {
      this.requestPointerLock();
    }
    this.emitSnapshot();
  }

  public playLockpickTick(success: boolean) {
    this.sound.playLockpickTick(success);
  }

  public completeLockpickMinigame(success: boolean) {
    const target = this.lockpickTarget;
    const car = this.lockpickCar;
    const house = this.lockpickHouse;
    this.lockpickMinigameOpen = false;
    this.lockpickTarget = null;
    this.lockpickCar = null;
    this.lockpickHouse = null;
    if (!success) {
      this.requestPointerLock();
      this.emitSnapshot();
      return;
    }
    if (target === 'hotel_204') {
      this.unlockHotelDoor(this.hotelVex.suite204Door, -1);
      this.sound.playCarUnlock();
      this.requestPointerLock();
      this.emitSnapshot();
      return;
    }
    if (target === 'house' && house) {
      this.unlockHouseDoor(house, false);
      this.sound.playCarUnlock();
      this.requestPointerLock();
      this.emitSnapshot();
      return;
    }
    if (!car) {
      this.requestPointerLock();
      this.emitSnapshot();
      return;
    }
    car.locked = false;
    car.lockLedMat.color.setHex(0x10b981);
    car.isNpcTraffic = false;
    car.speed = 0;
    car.driverModel.visible = false;
    this.sound.playCarUnlock();
    this.enterVehicle(car);
  }

  public cancelLockpickMinigame() {
    if (!this.lockpickMinigameOpen) return;
    this.lockpickMinigameOpen = false;
    this.lockpickTarget = null;
    this.lockpickCar = null;
    this.lockpickHouse = null;
    this.requestPointerLock();
    this.emitSnapshot();
  }

  public triggerSmashFromMinigame() {
    const target = this.lockpickTarget;
    const car = this.lockpickCar;
    const house = this.lockpickHouse;
    this.lockpickMinigameOpen = false;
    this.lockpickTarget = null;
    this.lockpickCar = null;
    this.lockpickHouse = null;
    if (target === 'hotel_204') {
      this.forceSuite204Door();
      this.requestPointerLock();
      this.emitSnapshot();
    } else if (target === 'house' && house) {
      this.unlockHouseDoor(house, true);
      this.requestPointerLock();
      this.emitSnapshot();
    } else if (car) {
      this.startSmashWindowCinematic(car);
    } else {
      this.requestPointerLock();
      this.emitSnapshot();
    }
  }

  private unlockHouseDoor(house: HouseSpec, noisy: boolean) {
    if (house.unlocked) return;
    house.unlocked = true;
    house.lockLedMat.color.setHex(0x10b981);
    house.doorPivot.rotation.y = Math.PI * 0.48;
    const col = this.colliders[house.colliderIndex];
    if (col) col.height = -1;
    if (noisy) {
      this.sound.playMetalCrash(0.48);
      this.spawnBurst(
        house.doorPos.clone().add(new THREE.Vector3(0, 1.1, 0)),
        0xfbbf24,
        14,
        2.8,
      );
    }
  }

  private unlockHotelDoor(door: HotelRoomDoorSpec, sideSign: 1 | -1) {
    if (door.unlocked) return;
    door.unlocked = true;
    door.lockLedMat.color.setHex(0x10b981);
    door.pivot.rotation.y = sideSign * -Math.PI * 0.48;
    const col = this.colliders[door.colliderIndex];
    if (col) col.height = -1;
  }

  private forceSuite204Door() {
    const door = this.hotelVex.suite204Door;
    if (door.unlocked) return;
    this.unlockHotelDoor(door, -1);
    this.sound.playMetalCrash(0.55);
    this.spawnBurst(
      door.doorPos.clone().add(new THREE.Vector3(0, 1.2, 0)),
      0xfbbf24,
      16,
      3.0,
    );
    const guard = this.npcs.find((n) => n.id === 'hotel_guard');
    if (guard && guard.alertState !== 'eliminated') {
      guard.alertState = 'combat';
      guard.lastKnownPlayerPos = this.playerPos.clone();
      guard.alertTimer = 16;
      this.speakNpc(guard, 'guard_combat_1');
    }
  }

  public selectHotelRoom(roomId: HotelRoomId) {
    if (this.phase !== 'playing' || this.isRagdoll) return;
    const door = this.hotelVex.rooms[roomId];
    const sideSign: 1 | -1 = roomId === '203' ? -1 : 1;
    this.unlockHotelDoor(door, sideSign);
    this.chosenHotelRoom = roomId;
    this.hotelRoomMenuOpen = false;
    if (this.hotelHeistState === 'none') {
      this.hotelHeistState = 'active';
    }
    this.sound.playHotelChime();
    this.sound.speak('hotel_heist_intel', { force: true });
    this.requestPointerLock();
    this.emitSnapshot();
  }

  public closeHotelRoomMenu() {
    if (!this.hotelRoomMenuOpen) return;
    this.hotelRoomMenuOpen = false;
    this.requestPointerLock();
    this.emitSnapshot();
  }

  public setConversationActive(active: boolean, npcId?: string | null) {
    this.conversationActive = active;
    this.activeTalkNpcId = active ? (npcId ?? this.activeTalkNpcId) : null;
    this.keys.clear();
    if (active) {
      this.weaponWheelOpen = false;
      this.appearanceMenuOpen = false;
      this.lockpickMinigameOpen = false;
      this.lockpickCar = null;
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } else {
      this.requestPointerLock();
    }
    this.emitSnapshot();
  }

  public async speakAiReply(
    npcId: string,
    replyText: string,
    mood: string,
  ) {
    const npc = this.npcs.find((n) => n.id === npcId);
    if (!npc || npc.alertState === 'eliminated') return;

    const dist = npc.position.distanceTo(this.playerPos);
    const voiceRole =
      npc.role === 'target'
        ? 'target'
        : npc.role === 'civilian' ||
            npc.role === 'clerk' ||
            npc.role === 'collector' ||
            npc.role === 'poor' ||
            npc.role === 'gentleman'
          ? 'civilian'
          : 'guard';

    void this.sound.speakDynamicText(
      npc.name,
      voiceRole,
      npc.voiceName,
      replyText,
      { npcId: npc.id, distance: dist, pan: 0 },
    );

    if (mood === 'flee') {
      npc.alertState = 'fleeing';
    } else if (mood === 'hostile') {
      npc.alertState = npc.role === 'clerk' ? 'threaten' : 'combat';
      if (npc.role === 'clerk') {
        npc.rig.weaponGroup.visible = true;
      }
      npc.lastKnownPlayerPos = this.playerPos.clone();
      npc.alertTimer = 10;
    } else if (mood === 'nervous' && npc.role === 'clerk') {
      npc.alertState = 'cowering';
    }
    this.emitSnapshot();
  }

  public toggleMute(): boolean {
    const next = !this.sound.isMuted();
    this.sound.setMuted(next);
    return next;
  }

  public inflictTestTrauma(
    kind: 'severRightArm' | 'severLeftLeg' | 'breakLeg' | 'breakRibs',
  ) {
    if (this.phase !== 'playing' || this.isRagdoll) return;
    if (kind === 'severRightArm') {
      this.applyLimbTrauma('rightArm', 'severed');
    } else if (kind === 'severLeftLeg') {
      this.applyLimbTrauma('leftLeg', 'severed');
    } else if (kind === 'breakLeg') {
      this.applyLimbTrauma('rightLeg', 'fractured');
    } else if (kind === 'breakRibs') {
      this.applyLimbTrauma('torso', 'fractured');
    }
    this.emitSnapshot();
  }

  public triggerRegeneration() {
    if (this.phase !== 'playing' || this.isRagdoll) return;
    const anyInjured = LIMB_IDS.some(
      (id) => this.limbs[id].condition !== 'intact',
    );
    if (!anyInjured || this.isRegenerating) return;

    this.isRegenerating = true;
    this.activeRegenStage = 'bone';
    this.lastPlayedRegenStage = 'bone';
    this.sound.playRegenStage('bone');
    this.sound.speak('assassin_regen_start', { force: true });

    LIMB_IDS.forEach((id) => {
      if (this.limbs[id].condition !== 'intact') {
        this.limbs[id].regenProgress = 0.01;
        this.limbs[id].stage = 'bone';
      }
    });
    this.emitSnapshot();
  }

  private applyLimbTrauma(limbId: LimbId, kind: 'fractured' | 'severed') {
    const cur = this.limbs[limbId];
    if (cur.condition === 'severed') return;
    if (limbId === 'torso' && kind === 'severed') kind = 'fractured';

    cur.condition = kind;
    cur.regenProgress = 0;
    cur.stage = 'none';
    this.isRegenerating = false;

    const worldPos = this.playerPos.clone().add(new THREE.Vector3(0, 1.25, 0));

    if (kind === 'severed' && limbId !== 'torso') {
      this.sound.playSever();
      this.sound.speak('assassin_injured');
      this.spawnBurst(worldPos, 0xb91c1c, 22, 3.8);
      this.spawnSeveredLimbDebris(limbId);
    } else {
      this.sound.playBoneBreak();
      this.sound.speak('assassin_fracture');
      this.spawnBurst(worldPos, 0xf59e0b, 14, 2.6);
    }
    applyAnatomicalState(this.assassin, limbId, cur, this.totalTime);
  }

  private spawnSeveredLimbDebris(
    limbId: 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg',
  ) {
    const isArm = limbId === 'leftArm' || limbId === 'rightArm';
    const g = new THREE.Group();

    const boneMat = new THREE.MeshStandardMaterial({
      color: 0xece5d2,
      roughness: 0.45,
    });
    const fleshMat = new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      roughness: 0.35,
    });
    const clothMat = new THREE.MeshStandardMaterial({
      color: 0x1a202c,
      roughness: 0.72,
    });

    const segGeo = new THREE.CylinderGeometry(
      isArm ? 0.045 : 0.065,
      isArm ? 0.038 : 0.055,
      isArm ? 0.56 : 0.78,
      8,
    );
    const seg = new THREE.Mesh(segGeo, clothMat);
    seg.castShadow = true;
    g.add(seg);

    const stumpCapGeo = new THREE.SphereGeometry(isArm ? 0.048 : 0.068, 8, 6);
    const stumpCap = new THREE.Mesh(stumpCapGeo, fleshMat);
    stumpCap.position.y = isArm ? 0.28 : 0.39;
    g.add(stumpCap);

    const tipBoneGeo = new THREE.CylinderGeometry(0.018, 0.022, 0.08, 6);
    const tipBone = new THREE.Mesh(tipBoneGeo, boneMat);
    tipBone.position.y = isArm ? 0.32 : 0.43;
    g.add(tipBone);

    const side = limbId === 'leftArm' || limbId === 'leftLeg' ? -1 : 1;
    g.position.set(
      this.playerPos.x + side * 0.4,
      this.playerPos.y + (isArm ? 1.35 : 0.65),
      this.playerPos.z,
    );
    this.scene.add(g);

    this.debris.push({
      mesh: g,
      velocity: new THREE.Vector3(
        side * (2.2 + Math.random() * 1.4),
        2.6,
        (Math.random() - 0.5) * 2.2,
      ),
      angVel: new THREE.Vector3(6, 4, 8),
      life: 9.0,
    });
  }

  private detachCarPart(
    car: DriveableVehicleSpec,
    part: THREE.Mesh,
    velScale: number,
  ) {
    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    part.getWorldPosition(worldPos);
    part.getWorldQuaternion(worldQuat);
    car.root.remove(part);
    part.position.copy(worldPos);
    part.quaternion.copy(worldQuat);
    this.scene.add(part);

    this.debris.push({
      mesh: part,
      velocity: new THREE.Vector3(
        (Math.random() - 0.5) * 6 * velScale,
        3.2 + Math.random() * 3,
        (Math.random() - 0.5) * 6 * velScale,
      ),
      angVel: new THREE.Vector3(5, 7, 4),
      life: 14.0,
    });
  }

  private shatterGlassPane(glass: DestructibleGlassSpec) {
    if (glass.shattered) return;
    glass.shattered = true;
    glass.mesh.visible = false;
    const col = this.colliders[glass.colliderIndex];
    if (col) col.height = -1; // disable collision cleanly
    this.sound.playGlassShatter();
    this.spawnBurst(glass.center, 0xa5f3fc, 28, 4.6);

    // Glass shattering startles nearby store clerk or guards without adding wanted stars
    const glassHearingRadius = 15 * WEATHER_CONFIGS[this.weather].hearingMult;
    for (const npc of this.npcs) {
      if (npc.alertState === 'eliminated') continue;
      const dist = npc.position.distanceTo(glass.center);
      if (dist > glassHearingRadius) continue;
      if (npc.role === 'clerk') {
        if (npc.storeClerkArchetype === 'threaten') {
          npc.alertState = 'threaten';
          npc.rig.weaponGroup.visible = true;
          this.speakNpc(npc, 'clerk_threat');
        } else {
          npc.alertState = 'cowering';
          this.speakNpc(npc, 'clerk_beg');
        }
      } else if (npc.role === 'guard' || npc.role === 'heavy') {
        if (npc.alertState === 'neutral' || npc.alertState === 'patrol') {
          npc.alertState = 'suspicious';
          npc.lastKnownPlayerPos = glass.center.clone();
          npc.alertTimer = 8;
        }
      }
    }
  }

  private spawnScorchDecal(x: number, y: number, z: number, radius: number) {
    if (this.decals.length >= 96) {
      const oldest = this.decals.shift();
      if (oldest) {
        this.scene.remove(oldest);
        oldest.geometry.dispose();
        (oldest.material as THREE.Material).dispose();
      }
    }
    const geo = new THREE.CircleGeometry(radius, 20);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x111113,
      roughness: 0.95,
      metalness: 0.05,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y + 0.03, z);
    this.scene.add(m);
    this.decals.push(m);
  }

  private triggerCarExplosion(
    car: DriveableVehicleSpec,
    killDriverIfInside = false,
  ) {
    if (car.exploded) return;
    car.exploded = true;
    car.health = 0;
    car.speed = 0;

    car.bodyMat.color.setHex(0x18181b);
    car.bodyMat.roughness = 0.94;
    car.bodyMat.metalness = 0.2;

    if (!car.windshieldBroken) {
      car.windshieldBroken = true;
      car.windshield.visible = false;
      car.windshieldCrackOverlay.visible = false;
    }
    if (!car.sideWindowsBroken) {
      car.sideWindowsBroken = true;
      car.sideWindows.visible = false;
      car.sideWinCrackOverlay.visible = false;
    }

    const partsToDetach: Array<[boolean, THREE.Mesh, () => void]> = [
      [car.frontBumperDetached, car.frontBumper, () => (car.frontBumperDetached = true)],
      [car.rearBumperDetached, car.rearBumper, () => (car.rearBumperDetached = true)],
      [car.hoodDetached, car.hood, () => (car.hoodDetached = true)],
      [car.trunkDetached, car.trunkLid, () => (car.trunkDetached = true)],
      [car.leftPanelDetached, car.leftPanel, () => (car.leftPanelDetached = true)],
      [car.rightPanelDetached, car.rightPanel, () => (car.rightPanelDetached = true)],
      [car.leftDoorDetached, car.leftDoor, () => (car.leftDoorDetached = true)],
      [car.rightDoorDetached, car.rightDoor, () => (car.rightDoorDetached = true)],
      [car.roofDetached, car.roof, () => (car.roofDetached = true)],
    ];
    for (const [already, mesh, mark] of partsToDetach) {
      if (!already && mesh.parent) {
        mark();
        this.detachCarPart(car, mesh, 1.9);
      }
    }

    this.sound.playCarExplosion();
    const origin = car.position.clone().add(new THREE.Vector3(0, 0.9, 0));
    this.spawnBurst(origin, 0xf97316, 48, 9.5);
    this.spawnBurst(origin, 0xfef08a, 36, 11.0);
    this.spawnBurst(origin.clone().add(new THREE.Vector3(0, 0.5, 0)), 0x27272a, 42, 6.5);
    const groundY = this.getGroundHeightAt(car.position.x, car.position.z, car.position.y);
    this.spawnScorchDecal(car.position.x, groundY, car.position.z, 3.6);

    // Blast shockwave onto nearby NPCs
    for (const npc of this.npcs) {
      if (npc.disposed) continue;
      const dist = npc.position.distanceTo(car.position);
      if (dist < 8.5) {
        const blastDir = npc.position.clone().sub(car.position).setY(0);
        if (blastDir.lengthSq() < 0.01) blastDir.set(1, 0, 0);
        blastDir.normalize();
        const blastPower = Math.max(4, (1 - dist / 8.5) * 14);
        if (npc.alertState === 'eliminated' && npc.euphoria) {
          applyEuphoriaImpulse(
            npc.euphoria,
            new THREE.Vector3(blastDir.x * blastPower, 4.8, blastDir.z * blastPower),
            0.7,
            npc.yaw,
          );
        } else if (npc.alertState !== 'eliminated') {
          this.damageNpc(npc, (1 - dist / 8.5) * 120, true, blastDir, 'firearm', 'torso', blastPower);
        }
      }
    }

    if (killDriverIfInside || this.activeVehicle === car) {
      if (this.activeVehicle === car) {
        car.speed = 6.5;
      }
      this.playerLastHitVel.set(
        (Math.random() - 0.5) * 8.5,
        6.5,
        (Math.random() - 0.5) * 8.5,
      );
      this.playerLastHitHeight = 1.05;
      setAssassinCrashInjuries(this.assassin, true);
      this.triggerWasted('crash');
    }
  }

  private damageVehicleAt(
    car: DriveableVehicleSpec,
    impactSpeed: number,
    hitSpot?: 'front' | 'rear' | 'side' | 'glass',
  ) {
    car.health -= impactSpeed * 2.5;
    this.sound.playMetalCrash(Math.min(1.3, impactSpeed / 14));

    const newModeActive = this.realismMode === 'new' && this.phase === 'playing';

    if (newModeActive) {
      // Intro-style spiderweb crack overlay on first impact, then full glass blowout on harder/second hit
      if (!car.windshieldBroken && (hitSpot === 'glass' || impactSpeed > 5.0)) {
        const wp = new THREE.Vector3();
        car.windshield.getWorldPosition(wp);
        if (!car.windshieldCracked && impactSpeed < 14.5 && hitSpot !== 'glass') {
          car.windshieldCracked = true;
          car.windshield.visible = true;
          car.windshieldCrackOverlay.visible = true;
          this.sound.playGlassShatter();
          this.spawnBurst(wp, 0xe0f2fe, 12, 2.4);
        } else {
          car.windshieldBroken = true;
          car.windshield.visible = false;
          car.windshieldCrackOverlay.visible = false;
          this.sound.playGlassShatter();
          this.spawnBurst(wp, 0xbae6fd, 24, 4.4);
        }
      }

      if (!car.sideWindowsBroken && (hitSpot === 'glass' || hitSpot === 'side' || impactSpeed > 8.5)) {
        const wp = new THREE.Vector3();
        car.sideWindows.getWorldPosition(wp);
        if (!car.sideWindowsCracked && impactSpeed < 15.5) {
          car.sideWindowsCracked = true;
          car.sideWindows.visible = true;
          car.sideWinCrackOverlay.visible = true;
          this.sound.playGlassShatter();
          this.spawnBurst(wp, 0xe0f2fe, 10, 2.2);
        } else {
          car.sideWindowsBroken = true;
          car.sideWindows.visible = false;
          car.sideWinCrackOverlay.visible = false;
          this.spawnBurst(wp, 0xbae6fd, 18, 3.8);
        }
      }

      if (hitSpot === 'front' && impactSpeed > 4.2) car.frontScratchDecal.visible = true;
      if (hitSpot === 'rear' && impactSpeed > 4.2) car.rearScratchDecal.visible = true;
      if (hitSpot === 'side' && impactSpeed > 4.0) {
        car.leftScratchDecal.visible = true;
        car.rightScratchDecal.visible = true;
      }

      if (!car.rearBumperDetached && hitSpot === 'rear' && impactSpeed > 6.5) {
        car.rearBumperDetached = true;
        this.detachCarPart(car, car.rearBumper, 1.0);
      }
      if (!car.trunkDetached && hitSpot === 'rear' && impactSpeed > 11.5) {
        car.trunkDetached = true;
        this.detachCarPart(car, car.trunkLid, 1.2);
      }
      if (!car.leftPanelDetached && impactSpeed > 12.0 && (hitSpot === 'front' || hitSpot === 'side')) {
        car.leftPanelDetached = true;
        this.detachCarPart(car, car.leftPanel, 1.05);
      }
      if (!car.rightPanelDetached && impactSpeed > 13.5 && (hitSpot === 'front' || hitSpot === 'side')) {
        car.rightPanelDetached = true;
        this.detachCarPart(car, car.rightPanel, 1.05);
      }
      if (!car.roofDetached && impactSpeed > 19.5) {
        car.roofDetached = true;
        this.detachCarPart(car, car.roof, 1.35);
      }
    } else {
      if (!car.windshieldBroken && (hitSpot === 'glass' || impactSpeed > 8)) {
        car.windshieldBroken = true;
        car.windshield.visible = false;
        const wp = new THREE.Vector3();
        car.windshield.getWorldPosition(wp);
        this.sound.playGlassShatter();
        this.spawnBurst(wp, 0xbae6fd, 22, 4.0);
      }

      if (!car.sideWindowsBroken && (hitSpot === 'glass' || impactSpeed > 13)) {
        car.sideWindowsBroken = true;
        car.sideWindows.visible = false;
        const wp = new THREE.Vector3();
        car.sideWindows.getWorldPosition(wp);
        this.spawnBurst(wp, 0xbae6fd, 18, 3.6);
      }
    }

    if (!car.frontBumperDetached && hitSpot !== 'rear' && impactSpeed > 7) {
      car.frontBumperDetached = true;
      this.detachCarPart(car, car.frontBumper, 1.0);
    }
    if (!car.rearBumperDetached && hitSpot === 'rear' && impactSpeed > 7) {
      car.rearBumperDetached = true;
      this.detachCarPart(car, car.rearBumper, 1.0);
    }
    if (!car.hoodDetached && impactSpeed > 11 && car.hood.parent) {
      car.hoodDetached = true;
      this.detachCarPart(car, car.hood, 1.2);
    }
    if (!car.leftDoorDetached && impactSpeed > 15) {
      car.leftDoorDetached = true;
      this.detachCarPart(car, car.leftDoor, 1.1);
    }
    if (!car.rightDoorDetached && impactSpeed > 17) {
      car.rightDoorDetached = true;
      this.detachCarPart(car, car.rightDoor, 1.1);
    }

    if (
      newModeActive &&
      car.health <= 0 &&
      !car.exploded &&
      (impactSpeed > 9 || Math.random() < 0.45)
    ) {
      this.triggerCarExplosion(car, this.activeVehicle === car);
    }
  }

  private spawnBurst(
    origin: THREE.Vector3,
    colorHex: number,
    count: number,
    speed: number,
  ) {
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = origin.x;
      positions[i * 3 + 1] = origin.y;
      positions[i * 3 + 2] = origin.z;
      velocities[i * 3] = (Math.random() - 0.5) * speed * 2;
      velocities[i * 3 + 1] = Math.random() * speed * 1.6;
      velocities[i * 3 + 2] = (Math.random() - 0.5) * speed * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: colorHex,
      size: 0.12,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    this.scene.add(pts);
    this.bursts.push({ points: pts, velocities, life: 0.55, maxLife: 0.55 });
  }

  private bindEvents() {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);

    const dom = this.renderer.domElement;
    dom.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    dom.addEventListener('touchstart', this.handleTouchStart, { passive: false });
    dom.addEventListener('touchmove', this.handleTouchMove, { passive: false });
    dom.addEventListener('touchend', this.handleTouchEnd);
    dom.addEventListener('touchcancel', this.handleTouchEnd);
    dom.addEventListener('contextmenu', this.handleContextMenu);
    dom.addEventListener('webglcontextlost', this.handleWebglLost);
  }

  private handleWebglLost = (e: Event) => {
    e.preventDefault();
    this.onContextLost?.();
  };

  private handleContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handlePointerLockChange = () => {
    this.pointerLocked =
      document.pointerLockElement === this.renderer.domElement;
    this.emitSnapshot();
  };

  private handleMouseDown = (e: MouseEvent) => {
    if (this.phase !== 'playing' || this.isRagdoll) return;
    if (
      this.weaponWheelOpen ||
      this.appearanceMenuOpen ||
      this.lockpickMinigameOpen ||
      this.hotelRoomMenuOpen ||
      this.supermarketOpen ||
      this.activeCinematic !== 'none' ||
      this.conversationActive
    ) {
      return;
    }
    this.sound.startAmbience();

    if (!this.pointerLocked) {
      this.requestPointerLock();
    }

    if (e.button === 0) {
      this.isMouseDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      if (!this.activeVehicle) {
        this.performPrimaryAttack();
      }
    } else if (e.button === 2 && !this.activeVehicle) {
      this.throwKunai();
    }
  };

  private handleMouseMove = (e: MouseEvent) => {
    if (
      this.phase !== 'playing' ||
      this.weaponWheelOpen ||
      this.appearanceMenuOpen ||
      this.lockpickMinigameOpen ||
      this.hotelRoomMenuOpen ||
      this.supermarketOpen ||
      this.activeCinematic !== 'none' ||
      this.conversationActive
    ) {
      return;
    }
    const sens = 0.0024;
    if (this.pointerLocked) {
      this.camYaw -= e.movementX * sens;
      this.camPitch = THREE.MathUtils.clamp(
        this.camPitch + e.movementY * sens,
        -0.38,
        0.72,
      );
    } else if (this.isMouseDragging) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.camYaw -= dx * 0.0045;
      this.camPitch = THREE.MathUtils.clamp(
        this.camPitch + dy * 0.0045,
        -0.38,
        0.72,
      );
    }
  };

  private handleMouseUp = () => {
    this.isMouseDragging = false;
  };

  private isTouchBlocked(): boolean {
    return (
      this.phase !== 'playing' ||
      this.isRagdoll ||
      this.weaponWheelOpen ||
      this.appearanceMenuOpen ||
      this.lockpickMinigameOpen ||
      this.hotelRoomMenuOpen ||
      this.elevatorMenuOpen ||
      this.ticketKioskOpen ||
      this.policeMenuOpen ||
      this.phoneOpen ||
      this.supermarketOpen ||
      this.activeCinematic !== 'none' ||
      this.conversationActive
    );
  }

  private handleTouchStart = (e: TouchEvent) => {
    if (this.isTouchBlocked()) return;
    e.preventDefault();
    this.sound.startAmbience();
    if (this.activeLookTouchId === null && e.changedTouches.length > 0) {
      const touch = e.changedTouches[0];
      this.activeLookTouchId = touch.identifier;
      this.lastLookTouchX = touch.clientX;
      this.lastLookTouchY = touch.clientY;
      this.isTouchLooking = true;
    }
  };

  private handleTouchMove = (e: TouchEvent) => {
    if (this.activeLookTouchId === null || this.isTouchBlocked()) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === this.activeLookTouchId) {
        e.preventDefault();
        const dx = touch.clientX - this.lastLookTouchX;
        const dy = touch.clientY - this.lastLookTouchY;
        this.lastLookTouchX = touch.clientX;
        this.lastLookTouchY = touch.clientY;
        this.camYaw -= dx * 0.0062;
        this.camPitch = THREE.MathUtils.clamp(
          this.camPitch + dy * 0.0052,
          -0.38,
          0.72,
        );
        break;
      }
    }
  };

  private handleTouchEnd = (e: TouchEvent) => {
    if (this.activeLookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.activeLookTouchId) {
        this.activeLookTouchId = null;
        this.isTouchLooking = false;
        break;
      }
    }
  };

  private resetVirtualInputs() {
    this.virtualMoveX = 0;
    this.virtualMoveZ = 0;
    this.virtualSprint = false;
    this.virtualThrottle = 0;
    this.virtualSteer = 0;
    this.virtualHandbrake = false;
    this.activeLookTouchId = null;
    this.isTouchLooking = false;
  }

  public setVirtualMovement(x: number, z: number) {
    this.virtualMoveX = THREE.MathUtils.clamp(x, -1, 1);
    this.virtualMoveZ = THREE.MathUtils.clamp(z, -1, 1);
  }

  public setVirtualSprint(active: boolean) {
    this.virtualSprint = active;
  }

  public setVirtualDriving(throttle: number, steer: number, handbrake: boolean) {
    this.virtualThrottle = THREE.MathUtils.clamp(throttle, -1, 1);
    this.virtualSteer = THREE.MathUtils.clamp(steer, -1, 1);
    this.virtualHandbrake = handbrake;
  }

  public triggerMobileAttack() {
    if (this.isTouchBlocked()) return;
    this.sound.startAmbience();
    if (this.activeVehicle) return;
    if (this.equippedWeapon === 'kunai' && !this.equippedConsumable) {
      this.throwKunai();
      return;
    }
    this.performPrimaryAttack();
  }

  public triggerMobileKunai() {
    if (this.isTouchBlocked() || this.activeVehicle) return;
    this.sound.startAmbience();
    this.throwKunai();
  }

  public triggerMobileInteract() {
    if (this.isTouchBlocked()) return;
    this.sound.startAmbience();
    if (
      !this.activeVehicle &&
      this.getCurrentZoneName() === 'Atelier Vex Boutique (Interior)' &&
      !this.getNearestVehicle(4.0)
    ) {
      this.toggleAppearanceMenu(true);
      return;
    }
    this.handleInteractKey();
  }

  public triggerMobileJump() {
    if (this.isTouchBlocked() || this.activeVehicle) return;
    this.sound.startAmbience();
    const floorY = this.getGroundHeightAt(
      this.playerPos.x,
      this.playerPos.z,
      this.playerPos.y,
    );
    if (this.playerPos.y <= floorY + 0.08) {
      const legBroken =
        this.limbs.leftLeg.condition !== 'intact' ||
        this.limbs.rightLeg.condition !== 'intact';
      this.playerVelY = legBroken ? 4.4 : 6.6;
    }
  }

  public triggerMobileCrouch() {
    if (this.isTouchBlocked() || this.activeVehicle) return;
    this.crouchToggled = !this.crouchToggled;
    this.emitSnapshot();
  }

  public triggerMobileTalk() {
    if (this.isTouchBlocked() || this.activeVehicle) return;
    this.sound.startAmbience();
    const talk = this.getTalkCandidate();
    if (talk) {
      this.setConversationActive(true, talk.id);
      this.onRequestTalk?.(talk);
    }
  }

  public triggerMobileSecondaryVehicle() {
    if (this.isTouchBlocked() || !this.activeVehicle) return;
    if (this.activeVehicle.variant === 'garbage_truck') {
      const nearTrash = this.trashStops.find(
        (ts) =>
          !ts.collected && ts.pos.distanceTo(this.activeVehicle!.position) < 5.5,
      );
      if (nearTrash) {
        this.collectTrashStop(nearTrash);
      }
    }
  }

  public triggerMobileWeaponWheel() {
    if (this.phase !== 'playing' || this.isRagdoll || this.activeCinematic !== 'none') {
      return;
    }
    this.toggleWeaponWheel();
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (this.conversationActive) {
      if (e.code === 'Escape') {
        this.setConversationActive(false);
      }
      return;
    }

    if (this.lockpickMinigameOpen) {
      if (e.code === 'Escape') {
        this.cancelLockpickMinigame();
      }
      return;
    }

    this.keys.add(e.code);
    if (this.phase === 'intro') {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        this.skipIntro();
      }
      return;
    }
    if (this.phase !== 'playing' || this.isRagdoll) return;

    if (this.activeCinematic !== 'none') return;

    if (this.phoneOpen) {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        this.togglePhone(false);
      }
      return;
    }

    if (this.elevatorMenuOpen) {
      if (e.code === 'Escape') {
        this.closeElevatorMenu();
      } else if (e.code === 'Digit1') {
        this.useHotelElevator(1);
      } else if (e.code === 'Digit2') {
        this.useHotelElevator(2);
      } else if (e.code === 'Digit3') {
        this.useHotelElevator(3);
      } else if (e.code === 'Digit4') {
        this.useHotelElevator(4);
      } else if (e.code === 'Digit5') {
        this.useHotelElevator(5);
      } else if (e.code === 'Digit6') {
        this.useHotelElevator(6);
      }
      return;
    }

    if (this.ticketKioskOpen) {
      if (e.code === 'Escape') {
        this.closeTicketKiosk();
      }
      return;
    }

    if (this.policeMenuOpen) {
      if (e.code === 'Escape') {
        this.closePoliceMenu();
      }
      return;
    }

    if (this.supermarketOpen) {
      if (e.code === 'Escape') {
        this.closeSupermarket();
      }
      return;
    }

    if (this.hotelRoomMenuOpen) {
      if (e.code === 'Escape') {
        this.closeHotelRoomMenu();
      }
      return;
    }

    if (this.appearanceMenuOpen) {
      if (e.code === 'Escape' || e.code === 'KeyB') {
        this.toggleAppearanceMenu(false);
      }
      return;
    }

    if (e.code === 'KeyG') {
      e.preventDefault();
      this.toggleWeaponWheel();
      return;
    }

    if (e.code === 'KeyP' && !this.activeVehicle) {
      e.preventDefault();
      this.togglePhone();
      return;
    }

    if (e.code === 'KeyJ' && this.wantedLevel >= 1) {
      e.preventDefault();
      this.surrenderToPolice();
      return;
    }

    if (e.code === 'KeyU') {
      this.consumeEquippedItem();
      return;
    }

    if (e.code === 'Digit8') {
      if (this.consumableInventory.energy_drink > 0) this.equipConsumable('energy_drink');
      return;
    }
    if (e.code === 'Digit9') {
      if (this.consumableInventory.bento_meal > 0) this.equipConsumable('bento_meal');
      return;
    }
    if (e.code === 'Digit0') {
      if (this.consumableInventory.medkit > 0) this.equipConsumable('medkit');
      else if (this.consumableInventory.wine > 0) this.equipConsumable('wine');
      return;
    }

    if (this.weaponWheelOpen) {
      if (e.code === 'Digit1') this.setWeapon('unarmed');
      else if (e.code === 'Digit2') this.setWeapon('blades');
      else if (e.code === 'Digit3') this.setWeapon('kunai');
      else if (e.code === 'Digit4') this.setWeapon('pistol');
      else if (e.code === 'Digit5') this.setWeapon('shotgun');
      else if (e.code === 'Digit6') this.setWeapon('lockpick');
      else if (e.code === 'Digit7') this.setWeapon('phone');
      else if (e.code === 'Escape') this.toggleWeaponWheel(false);
      return;
    }

    if (
      e.code === 'KeyB' &&
      !this.activeVehicle &&
      this.getCurrentZoneName() === 'Atelier Vex Boutique (Interior)'
    ) {
      this.toggleAppearanceMenu(true);
      return;
    }

    if (e.code === 'KeyE') {
      this.handleInteractKey();
      return;
    }

    if (e.code === 'KeyN') {
      this.cycleWeather();
      return;
    }

    if (e.code === 'KeyT' && !this.activeVehicle) {
      const talk = this.getTalkCandidate();
      if (talk) {
        this.setConversationActive(true, talk.id);
        this.onRequestTalk?.(talk);
      }
      return;
    }

    if (this.activeVehicle) {
      if (e.code === 'KeyF' && this.activeVehicle.variant === 'garbage_truck') {
        const nearTrash = this.trashStops.find(
          (ts) => !ts.collected && ts.pos.distanceTo(this.activeVehicle!.position) < 5.5,
        );
        if (nearTrash) {
          this.collectTrashStop(nearTrash);
        }
      }
      return;
    }

    const floorY = this.getGroundHeightAt(this.playerPos.x, this.playerPos.z, this.playerPos.y);
    if (e.code === 'KeyC' || e.code === 'ControlLeft') {
      this.crouchToggled = !this.crouchToggled;
    } else if (e.code === 'KeyF') {
      this.performPrimaryAttack();
    } else if (e.code === 'KeyQ') {
      this.throwKunai();
    } else if (e.code === 'KeyR') {
      this.triggerRegeneration();
    } else if (e.code === 'Space' && this.playerPos.y <= floorY + 0.08) {
      const legBroken =
        this.limbs.leftLeg.condition !== 'intact' ||
        this.limbs.rightLeg.condition !== 'intact';
      this.playerVelY = legBroken ? 4.4 : 6.6;
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private getNearestVehicle(maxDist = 3.8): DriveableVehicleSpec | null {
    let best: DriveableVehicleSpec | null = null;
    let bestD = maxDist;
    for (const v of this.vehicles) {
      const d = v.position.distanceTo(this.playerPos);
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  private enterVehicle(car: DriveableVehicleSpec) {
    this.activeVehicle = car;
    car.isNpcTraffic = false;
    car.driverModel.visible = false;
    this.crouchToggled = false;
    this.assassin.root.visible = false;
    // Clear parked collider while driving
    const col = this.colliders[car.colliderIndex];
    if (col) col.height = -1;
    this.sound.playCarDoor();
    this.requestPointerLock();
    this.emitSnapshot();
  }

  private startSmashWindowCinematic(car: DriveableVehicleSpec) {
    car.speed = 0;
    car.isNpcTraffic = false;
    car.driverModel.visible = false;

    this.activeCinematic = 'smash_car_window';
    this.cinematicTimer = 0;
    this.smashCar = car;
    this.smashWindowBroken = false;
    this.smashPainCried = false;
    this.crouchToggled = false;
    this.keys.clear();
    this.weaponWheelOpen = false;
    this.appearanceMenuOpen = false;
    this.lockpickMinigameOpen = false;
    this.lockpickCar = null;

    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.emitSnapshot();
  }

  private getOceanDumpCandidate(): NpcEntity | null {
    if (this.currentMap !== 'coast' || this.oceanShoreZ === null || this.activeVehicle) {
      return null;
    }
    for (const n of this.npcs) {
      if (n.alertState !== 'eliminated' || n.disposed) continue;
      if (
        n.position.distanceTo(this.playerPos) < 3.4 &&
        n.position.z >= this.oceanShoreZ - 20
      ) {
        return n;
      }
    }
    return null;
  }

  private collectTrashStop(stop: TrashStopSpec) {
    if (stop.collected) return;
    stop.collected = true;
    stop.group.visible = false;
    stop.ringMesh.visible = false;
    this.trashCollectedIds.add(stop.id);
    const total = this.trashStops.length || 5;
    const count = this.trashCollectedIds.size;
    const bonus = count >= total ? 300 : 0;
    this.cash += 90 + bonus;
    this.sound.playTrashCompactor();
    this.sound.speak(count >= total ? 'trash_complete' : 'trash_pickup', {
      force: true,
    });
    this.spawnBurst(
      stop.pos.clone().add(new THREE.Vector3(0, 0.85, 0)),
      0x22c55e,
      20,
      3.0,
    );
    if (this.ws && this.mpStatus === 'connected') {
      try {
        this.ws.send(JSON.stringify({ type: 'trash:collect', trashId: stop.id }));
      } catch {
        // ignore
      }
    }
    this.emitSnapshot();
  }

  private handleInteractKey() {
    if (this.activeVehicle) {
      if (this.activeVehicle.variant === 'garbage_truck') {
        const nearTrash = this.trashStops.find(
          (ts) => !ts.collected && ts.pos.distanceTo(this.activeVehicle!.position) < 5.5,
        );
        if (nearTrash) {
          this.collectTrashStop(nearTrash);
          return;
        }
      }
      this.toggleVehicleEntry();
      return;
    }

    // Police Holding Cell Bail Terminal
    if (
      this.inHoldingCell &&
      this.cellBailPos &&
      this.playerPos.distanceTo(this.cellBailPos) < 3.2
    ) {
      this.payHoldingCellBail();
      return;
    }

    // Police Precinct Booking Desk (Bail companions from street fights!)
    if (
      this.policeDeskPos &&
      !this.inHoldingCell &&
      this.playerPos.distanceTo(this.policeDeskPos) < 3.6
    ) {
      this.policeMenuOpen = true;
      this.keys.clear();
      this.weaponWheelOpen = false;
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      this.emitSnapshot();
      return;
    }

    // 24H SuperMart Checkout Counter
    if (
      this.supermarketCheckoutPos &&
      this.playerPos.distanceTo(this.supermarketCheckoutPos) < 3.4
    ) {
      this.supermarketOpen = true;
      this.keys.clear();
      this.weaponWheelOpen = false;
      this.sound.playElevatorDing();
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      this.emitSnapshot();
      return;
    }

    // Extra World Missions (Meridian Bank Hack, Airport Hangar Case, Coast Pier Crate, Sky Observatory Relay)
    const nearExtra = this.extraMissions.find(
      (m) => !m.completed && this.playerPos.distanceTo(m.pos) < 3.2,
    );
    if (nearExtra) {
      nearExtra.completed = true;
      nearExtra.mesh.visible = false;
      nearExtra.ringMesh.visible = false;
      this.cash += nearExtra.rewardCash;
      if (nearExtra.id === 'bank_hack') this.bankDataHacked = true;
      else if (nearExtra.id === 'airport_briefcase') this.airportBriefcaseRecovered = true;
      else if (nearExtra.id === 'coast_smuggler') this.coastPackageRecovered = true;
      else if (nearExtra.id === 'sky_relay') this.skyRelayHacked = true;
      this.sound.playHeistPickup();
      this.sound.speak('mission_complete_voice', { force: true });
      this.spawnBurst(nearExtra.pos.clone().add(new THREE.Vector3(0, 1.0, 0)), 0x38bdf8, 24, 3.6);
      this.emitSnapshot();
      return;
    }

    // Airport Ticket Kiosk (Buy ticket to Coast or Sky City)
    if (this.airportDeskPos && this.playerPos.distanceTo(this.airportDeskPos) < 3.6) {
      this.ticketKioskOpen = true;
      this.keys.clear();
      this.weaponWheelOpen = false;
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      this.emitSnapshot();
      return;
    }

    // Airport Gate Boarding Stairs (Wanted level triggers Flight 409 incident!)
    if (this.planeBoardPos && this.playerPos.distanceTo(this.planeBoardPos) < 4.0) {
      if (this.wantedLevel > 0) {
        this.sound.playJetFlyover();
        this.switchMap('plane_incident');
        this.activeCinematic = 'plane_threat';
        this.cinematicTimer = 0;
        this.planeIntegrity = 100;
        this.marshalThreatSpoken = false;
        this.equippedWeapon = 'pistol';
        setAssassinWeaponVisual(this.assassin, 'pistol');
        this.emitSnapshot();
      } else if (this.hasPlaneTicketTo) {
        const dest = this.hasPlaneTicketTo;
        this.hasPlaneTicketTo = null;
        this.sound.playJetFlyover();
        this.switchMap(dest);
      } else {
        this.ticketKioskOpen = true;
        this.keys.clear();
        if (document.pointerLockElement) {
          document.exitPointerLock?.();
        }
        this.emitSnapshot();
      }
      return;
    }

    // Coast / Sky Return Charter Flight ($150, or $0 if returning cleanly)
    if (this.mapReturnPos && this.playerPos.distanceTo(this.mapReturnPos) < 3.8) {
      if (this.wantedLevel > 0) {
        this.sound.playJetFlyover();
        this.switchMap('plane_incident');
        this.activeCinematic = 'plane_threat';
        this.cinematicTimer = 0;
        this.planeIntegrity = 100;
        this.marshalThreatSpoken = false;
        this.equippedWeapon = 'pistol';
        setAssassinWeaponVisual(this.assassin, 'pistol');
        this.emitSnapshot();
      } else {
        const fare = Math.min(this.cash, 150);
        this.cash -= fare;
        this.sound.playJetFlyover();
        this.switchMap('city', new THREE.Vector3(144, 0.14, 10));
      }
      return;
    }

    // Coast Ocean Body Disposal near Beach / Shore
    const dumpCandidate = this.getOceanDumpCandidate();
    if (dumpCandidate) {
      this.oceanDumpNpc = dumpCandidate;
      this.oceanDumpStartPos.copy(dumpCandidate.position);
      this.oceanDumpSplashed = false;
      this.activeCinematic = 'ocean_dump';
      this.cinematicTimer = 0;
      this.keys.clear();
      this.emitSnapshot();
      return;
    }

    // Prison Needs & Escape Stations
    if (this.currentMap === 'prison' && this.prisonStations) {
      const ps = this.prisonStations;
      if (this.playerPos.distanceTo(ps.eatPos) < 3.2) {
        this.prisonNeeds.hunger = 100;
        this.prisonNeeds.energy = Math.min(100, this.prisonNeeds.energy + 8);
        this.health = Math.min(this.maxHealth, this.health + 18);
        this.sound.playHeistPickup();
        this.spawnBurst(ps.eatPos.clone().add(new THREE.Vector3(0, 1.1, 0)), 0x10b981, 12, 2.2);
        this.emitSnapshot();
        return;
      }
      if (this.playerPos.distanceTo(ps.trainPos) < 3.2) {
        this.prisonNeeds.strength = Math.min(100, this.prisonNeeds.strength + 18);
        this.prisonNeeds.energy = Math.max(0, this.prisonNeeds.energy - 12);
        this.prisonNeeds.hygiene = Math.max(0, this.prisonNeeds.hygiene - 10);
        this.sound.playWeightClang();
        this.spawnBurst(ps.trainPos.clone().add(new THREE.Vector3(0, 1.0, 0)), 0xf59e0b, 14, 2.5);
        this.emitSnapshot();
        return;
      }
      if (this.playerPos.distanceTo(ps.restroomPos) < 3.0) {
        this.prisonNeeds.hygiene = 100;
        this.sound.playWaterSplash();
        this.spawnBurst(ps.restroomPos.clone().add(new THREE.Vector3(0, 1.0, 0)), 0x38bdf8, 14, 2.2);
        this.emitSnapshot();
        return;
      }
      if (this.playerPos.distanceTo(ps.sleepPos) < 3.2) {
        this.prisonNeeds.energy = 100;
        this.health = this.maxHealth;
        this.inGameMinutes = (this.inGameMinutes + 360) % (24 * 60);
        this.sound.playHotelChime();
        this.spawnBurst(ps.sleepPos.clone().add(new THREE.Vector3(0, 1.0, 0)), 0x818cf8, 14, 2.0);
        this.emitSnapshot();
        return;
      }
      if (this.playerPos.distanceTo(ps.escapePos) < 3.0) {
        const gain = this.equippedWeapon === 'lockpick' ? 50 : 34;
        this.prisonEscapeProgress = Math.min(100, this.prisonEscapeProgress + gain);
        this.sound.playMetalCrash(0.5);
        this.spawnBurst(ps.escapePos.clone().add(new THREE.Vector3(0, 0.4, 0)), 0xfbbf24, 16, 2.8);
        if (this.prisonEscapeProgress >= 100) {
          this.prisonEscapeProgress = 0;
          this.sound.playPrisonBuzzer();
          this.sound.speak('prison_escape', { force: true });
          this.switchMap('city', new THREE.Vector3(84, 0, 86));
          this.wantedLevel = 2;
        }
        this.emitSnapshot();
        return;
      }
    }

    // 0a. Hotel Vex Glass Elevator (1F .. 6F)
    const elevDx = this.playerPos.x - this.hotelVex.elevatorPos.x;
    const elevDz = this.playerPos.z - this.hotelVex.elevatorPos.z;
    if (!this.elevatorRiding && Math.hypot(elevDx, elevDz) < 2.6) {
      this.elevatorMenuOpen = true;
      this.keys.clear();
      this.weaponWheelOpen = false;
      this.sound.playElevatorDing();
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      this.emitSnapshot();
      return;
    }

    // 0b. Bar Wine Serving Cinematic at 24H Neon Lounge Counter
    if (
      !this.hasWine &&
      !this.wineDelivered &&
      this.playerPos.distanceTo(this.barWinePos) < 3.4
    ) {
      this.startBarWineCinematic();
      return;
    }

    // 0c. Elegant House Ravenscroft Villa — Deliver Wine or Speak with Gentleman in Suit
    const gentleman = this.npcs.find((n) => n.role === 'gentleman' && n.alertState !== 'eliminated');
    if (
      gentleman &&
      (this.playerPos.distanceTo(gentleman.position) < 3.4 ||
        this.playerPos.distanceTo(this.villaTablePos) < 3.0)
    ) {
      if (this.hasWine && !this.wineDelivered) {
        this.startDeliverWineCinematic();
      } else {
        this.speakNpc(gentleman, this.wineDelivered ? 'suit_man_greet' : 'suit_man_no_wine');
      }
      return;
    }

    // 0d. Give $50 to a struggling Citizen (poor NPC)
    const poorNear = this.npcs.find(
      (n) =>
        n.role === 'poor' &&
        n.alertState !== 'eliminated' &&
        !this.helpedNpcIds.has(n.id) &&
        n.position.distanceTo(this.playerPos) < 3.0,
    );
    if (poorNear) {
      if (this.cash >= 50) {
        this.cash -= 50;
        this.helpedNpcIds.add(poorNear.id);
        this.peopleHelped += 1;
        this.poorCelebrateTimer.set(poorNear.id, 3.2);
        this.sound.playCoinChime();
        this.speakNpc(poorNear, this.peopleHelped % 2 === 1 ? 'poor_grateful_1' : 'poor_grateful_2');
        this.spawnBurst(
          poorNear.position.clone().add(new THREE.Vector3(0, 1.35, 0)),
          0x10b981,
          16,
          2.6,
        );
        this.emitSnapshot();
      } else {
        this.speakNpc(poorNear, 'poor_beg_1');
      }
      return;
    }

    // 0e. Residential Houses: Oak Drive Side Mission, Stealable Safes, & Lockpick/Force Doors
    for (const h of this.houses) {
      if (
        h.sideItemPos &&
        !h.sideItemDone &&
        this.playerPos.distanceTo(h.sideItemPos) < 2.6
      ) {
        h.sideItemDone = true;
        if (h.sideItemMesh) h.sideItemMesh.visible = false;
        this.oakDriveRecovered = true;
        this.cash += 400;
        this.sound.playHeistPickup();
        this.sound.speak('side_mission_done', { force: true });
        this.spawnBurst(h.sideItemPos.clone(), 0x38bdf8, 22, 3.4);
        this.emitSnapshot();
        return;
      }
      if (!h.robbed && h.unlocked && this.playerPos.distanceTo(h.safePos) < 2.6) {
        h.robbed = true;
        this.robbedHouses.add(h.id);
        this.cash += h.lootCash;
        this.sound.playCoinChime();
        this.sound.speak('burglary_loot', { force: true });
        this.spawnBurst(h.safePos.clone(), 0xfbbf24, 22, 3.4);
        this.emitSnapshot();
        return;
      }
      if (!h.unlocked && this.playerPos.distanceTo(h.doorPos) < 2.8) {
        if (this.equippedWeapon === 'lockpick') {
          this.lockpickTarget = 'house';
          this.lockpickHouse = h;
          this.lockpickCar = null;
          this.lockpickMinigameOpen = true;
          this.keys.clear();
          if (document.pointerLockElement) {
            document.exitPointerLock?.();
          }
          this.emitSnapshot();
        } else {
          this.unlockHouseDoor(h, true);
          this.emitSnapshot();
        }
        return;
      }
    }

    // 1. Steal Encrypted Obsidian Ledger in Suite 204
    if (
      !this.hotelVex.ledgerStolen &&
      this.hotelVex.suite204Door.unlocked &&
      this.playerPos.distanceTo(this.hotelVex.ledgerPos) < 3.0
    ) {
      this.hotelVex.ledgerStolen = true;
      this.hotelVex.ledgerMesh.visible = false;
      this.hotelHeistState = 'completed';
      this.cash += 500;
      this.sound.playHeistPickup();
      this.sound.speak('assassin_heist_done', { force: true });
      this.spawnBurst(this.hotelVex.ledgerPos.clone(), 0x10b981, 24, 3.6);
      this.emitSnapshot();
      return;
    }

    // 2. Unlock Suite 204 Door (silent lockpick vs forceful alert)
    if (
      !this.hotelVex.suite204Door.unlocked &&
      this.playerPos.distanceTo(this.hotelVex.suite204Door.doorPos) < 2.8
    ) {
      if (this.equippedWeapon === 'lockpick') {
        this.lockpickTarget = 'hotel_204';
        this.lockpickCar = null;
        this.lockpickMinigameOpen = true;
        this.keys.clear();
        if (document.pointerLockElement) {
          document.exitPointerLock?.();
        }
        this.emitSnapshot();
      } else {
        this.forceSuite204Door();
        this.emitSnapshot();
      }
      return;
    }

    // 3. Rest in chosen Hotel Suite bed to heal & regenerate limbs
    if (this.chosenHotelRoom) {
      const chosenDoor = this.hotelVex.rooms[this.chosenHotelRoom];
      if (
        chosenDoor.bedPos &&
        this.playerPos.distanceTo(chosenDoor.bedPos) < 3.2
      ) {
        this.health = this.maxHealth;
        this.stamina = 100;
        this.isRegenerating = false;
        this.activeRegenStage = 'none';
        LIMB_IDS.forEach((id) => {
          this.limbs[id] = { condition: 'intact', regenProgress: 0, stage: 'none' };
          applyAnatomicalState(this.assassin, id, this.limbs[id], this.totalTime);
        });
        this.sound.playHotelChime();
        this.spawnBurst(
          this.playerPos.clone().add(new THREE.Vector3(0, 1.2, 0)),
          0x38bdf8,
          18,
          2.5,
        );
        this.emitSnapshot();
        return;
      }
    }

    // 4. Hotel Vex Front Desk check-in / change suite
    if (this.playerPos.y < 3.5 && this.playerPos.distanceTo(this.hotelVex.deskPos) < 4.0) {
      if (!this.hotelCheckinDone) {
        this.startHotelCheckinCinematic();
      } else {
        this.hotelRoomMenuOpen = true;
        this.keys.clear();
        if (document.pointerLockElement) {
          document.exitPointerLock?.();
        }
        this.emitSnapshot();
      }
      return;
    }

    // Trash Collection Side Mission Stops (On foot)
    const nearTrashFoot = this.trashStops.find(
      (ts) => !ts.collected && this.playerPos.distanceTo(ts.pos) < 3.2,
    );
    if (nearTrashFoot) {
      this.collectTrashStop(nearTrashFoot);
      return;
    }

    this.toggleVehicleEntry();
  }

  private startBarWineCinematic() {
    this.activeCinematic = 'bar_wine_serve';
    this.cinematicTimer = 0;
    this.wineCinematicServed = false;
    this.crouchToggled = false;
    this.keys.clear();
    this.weaponWheelOpen = false;
    this.appearanceMenuOpen = false;
    setAssassinWeaponVisual(this.assassin, 'unarmed');
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    const bartender = this.npcs.find((n) => n.id === 'clerk_lounge');
    if (bartender) {
      this.speakNpc(bartender, 'bartender_serve_wine');
    } else {
      this.sound.speak('bartender_serve_wine', { force: true });
    }
    this.emitSnapshot();
  }

  private startDeliverWineCinematic() {
    this.activeCinematic = 'deliver_wine';
    this.cinematicTimer = 0;
    this.wineDeliveryRewarded = false;
    this.crouchToggled = false;
    this.keys.clear();
    this.weaponWheelOpen = false;
    this.appearanceMenuOpen = false;
    setAssassinWeaponVisual(this.assassin, 'unarmed');
    this.assassin.handWeapons.wineBottle.visible = true;
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.emitSnapshot();
  }

  private startHotelCheckinCinematic() {
    this.activeCinematic = 'hotel_checkin';
    this.cinematicTimer = 0;
    this.hotelGreetingSpoken = false;
    this.crouchToggled = false;
    this.keys.clear();
    this.weaponWheelOpen = false;
    this.appearanceMenuOpen = false;
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    const concierge = this.npcs.find((n) => n.id === 'hotel_concierge');
    if (concierge) {
      this.speakNpc(concierge, 'hotel_concierge_greet');
    } else {
      this.sound.speak('hotel_concierge_greet', { force: true });
    }
    this.emitSnapshot();
  }

  private toggleVehicleEntry() {
    if (this.activeVehicle) {
      const car = this.activeVehicle;
      car.speed *= 0.25;
      // Restore car collider at current resting pose
      const halfX =
        Math.abs(Math.cos(car.yaw)) * 1.05 + Math.abs(Math.sin(car.yaw)) * 2.2;
      const halfZ =
        Math.abs(Math.sin(car.yaw)) * 1.05 + Math.abs(Math.cos(car.yaw)) * 2.2;
      const col = this.colliders[car.colliderIndex];
      if (col) {
        col.minX = car.position.x - halfX;
        col.maxX = car.position.x + halfX;
        col.minZ = car.position.z - halfZ;
        col.maxZ = car.position.z + halfZ;
        col.height = 1.58;
      }

      // Exit to left driver side (+X in +Z forward space rotated by yaw)
      this.playerPos.set(
        car.position.x + Math.cos(car.yaw) * 1.85,
        this.getGroundHeightAt(car.position.x, car.position.z),
        car.position.z - Math.sin(car.yaw) * 1.85,
      );
      this.assassin.root.visible = true;
      this.activeVehicle = null;
      this.sound.playCarDoor();
      this.emitSnapshot();
      return;
    }

    const near = this.getNearestVehicle(4.0);
    if (!near) return;
    const hadNpcDriver = near.isNpcTraffic || near.driverModel.visible;
    near.speed = 0;
    near.isNpcTraffic = false;
    near.driverModel.visible = false;

    if (this.realismMode === 'new' && hadNpcDriver) {
      near.locked = false;
      this.startCarjackCinematic(near);
      return;
    }

    if (near.locked) {
      if (this.equippedWeapon === 'lockpick') {
        this.lockpickTarget = 'car';
        this.lockpickCar = near;
        this.lockpickMinigameOpen = true;
        this.keys.clear();
        this.weaponWheelOpen = false;
        this.appearanceMenuOpen = false;
        if (document.pointerLockElement) {
          document.exitPointerLock?.();
        }
        this.emitSnapshot();
      } else {
        this.startSmashWindowCinematic(near);
      }
      return;
    }

    this.enterVehicle(near);
  }

  private dropNpcHeldProps(npc: NpcEntity) {
    const dropOrigin = new THREE.Vector3(
      npc.position.x + Math.sin(npc.yaw) * 0.35,
      npc.position.y + 1.02,
      npc.position.z + Math.cos(npc.yaw) * 0.35,
    );
    let droppedAny = false;

    const spawnDroppedProp = (
      geo: THREE.BufferGeometry,
      color: number,
      offsetSide: number,
    ) => {
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(
        dropOrigin.x + Math.cos(npc.yaw) * offsetSide * 0.22,
        dropOrigin.y,
        dropOrigin.z - Math.sin(npc.yaw) * offsetSide * 0.22,
      );
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.debris.push({
        mesh,
        velocity: new THREE.Vector3(
          (Math.random() - 0.5) * 1.4,
          1.2 + Math.random() * 0.8,
          (Math.random() - 0.5) * 1.4,
        ),
        angVel: new THREE.Vector3(
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8,
        ),
        life: 6.5,
      });
      droppedAny = true;
    };

    if (npc.rig.phoneMesh.visible) {
      npc.rig.phoneMesh.visible = false;
      npc.callTimer = 0;
      spawnDroppedProp(new THREE.BoxGeometry(0.08, 0.14, 0.02), 0x1e293b, 1);
    }
    if (npc.rig.posterMesh.visible) {
      npc.rig.posterMesh.visible = false;
      npc.targetPosterId = null;
      spawnDroppedProp(new THREE.BoxGeometry(0.36, 0.015, 0.48), 0xf8fafc, -1);
    }
    if (npc.rig.heldBag && npc.rig.heldBag.visible) {
      npc.rig.heldBag.visible = false;
      const bagGeo = new THREE.DodecahedronGeometry(0.2, 0);
      bagGeo.scale(0.85, 1.25, 0.85);
      spawnDroppedProp(bagGeo, 0x111827, -1);
    }
    if (
      npc.rig.weaponGroup.visible &&
      (npc.role === 'clerk' || npc.role === 'civilian' || npc.role === 'inmate')
    ) {
      npc.rig.weaponGroup.visible = false;
      spawnDroppedProp(new THREE.BoxGeometry(0.06, 0.09, 0.34), 0x18181b, -1);
    }

    if (droppedAny) {
      this.sound.playPropDrop();
      this.spawnBurst(dropOrigin, 0x94a3b8, 10, 2.2);
    }
  }

  private startCarjackCinematic(car: DriveableVehicleSpec) {
    this.activeCinematic = 'carjack_pull_out';
    this.cinematicTimer = 0;
    this.carjackCar = car;
    this.carjackStartPos.copy(this.playerPos);
    this.carjackPulledOut = false;
    this.keys.clear();
    this.weaponWheelOpen = false;
    this.appearanceMenuOpen = false;

    const sideX = Math.cos(car.yaw);
    const sideZ = -Math.sin(car.yaw);
    const seatDoorPos = new THREE.Vector3(
      car.position.x + sideX * 0.78,
      this.getGroundHeightAt(car.position.x + sideX * 0.78, car.position.z + sideZ * 0.78),
      car.position.z + sideZ * 0.78,
    );
    const driver = this.spawnDynamicStreetNpc(
      `carjack_driver_${Math.floor(performance.now())}`,
      'Motorist',
      'civilian',
      seatDoorPos,
      car.yaw + Math.PI / 2,
    );
    this.carjackNpc = driver;

    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.sound.playCarDoor();
    this.sound.speak('carjack_yank', { force: true });
    this.emitSnapshot();
  }

  private updateCarjackCinematic(rawDt: number) {
    this.cinematicTimer += rawDt;
    const t = this.cinematicTimer;
    const car = this.carjackCar;
    const driver = this.carjackNpc;
    if (!car) {
      this.activeCinematic = 'none';
      return;
    }

    const sideX = Math.cos(car.yaw);
    const sideZ = -Math.sin(car.yaw);
    const groundY = this.getGroundHeightAt(car.position.x + sideX * 1.4, car.position.z + sideZ * 1.4);

    if (t < 0.52) {
      const p = t / 0.52;
      const approachX = THREE.MathUtils.lerp(this.carjackStartPos.x, car.position.x + sideX * 1.36, p);
      const approachZ = THREE.MathUtils.lerp(this.carjackStartPos.z, car.position.z + sideZ * 1.36, p);
      this.playerPos.set(approachX, groundY, approachZ);
      this.playerYaw = this.dampAngle(this.playerYaw, car.yaw - Math.PI / 2, 14, rawDt);
      this.assassin.root.position.copy(this.playerPos);
      this.assassin.root.rotation.y = this.playerYaw;
      this.assassin.pelvis.position.y = THREE.MathUtils.lerp(0.94, 0.88, p);
      this.assassin.waistPivot.rotation.y = 0.24 * p;
      this.assassin.torsoPivot.rotation.x = 0.28 * p;
      this.assassin.limbs.leftArm.pivot.rotation.x = -1.38 * p;
      this.assassin.limbs.rightArm.pivot.rotation.x = -1.48 * p;
      this.assassin.limbs.leftArm.lowerPivot.rotation.x = -0.68 * p;
      this.assassin.limbs.rightArm.lowerPivot.rotation.x = -0.76 * p;
      this.assassin.limbs.leftLeg.pivot.rotation.x = -0.24 * p;
      this.assassin.limbs.rightLeg.pivot.rotation.x = 0.22 * p;
      this.assassin.limbs.leftLeg.lowerPivot.rotation.x = 0.44 * p;
      this.assassin.limbs.rightLeg.lowerPivot.rotation.x = 0.52 * p;

      if (driver && t >= 0.28 && driver.speechCooldown > 0) {
        driver.speechCooldown = -1;
        this.speakNpc(driver, 'carjack_driver');
      }
      if (driver) {
        driver.rig.neckPivot.rotation.y = 0.72 * p;
        driver.rig.leftArm.rotation.x = -0.95 * p;
        driver.rig.leftForearm.rotation.x = -0.85 * p;
      }
    } else if (t < 1.45) {
      const p = (t - 0.52) / 0.93;
      if (!this.carjackPulledOut) {
        this.carjackPulledOut = true;
        this.sound.playCarjackScuffle();
        this.spawnBurst(
          new THREE.Vector3(car.position.x + sideX * 1.1, groundY + 1.0, car.position.z + sideZ * 1.1),
          0xe2e8f0,
          12,
          2.6,
        );
      }

      // Assassin plants wide feet, coils waist & yanks driver sprawled onto asphalt
      this.playerPos.set(
        car.position.x + sideX * (1.36 + p * 0.46),
        groundY,
        car.position.z + sideZ * (1.36 + p * 0.46),
      );
      this.assassin.root.position.copy(this.playerPos);
      this.assassin.pelvis.position.y = 0.87;
      this.assassin.waistPivot.rotation.y = THREE.MathUtils.lerp(0.24, -0.45, p);
      this.assassin.torsoPivot.rotation.x = THREE.MathUtils.lerp(0.28, -0.18, p);
      this.assassin.limbs.leftArm.pivot.rotation.x = THREE.MathUtils.lerp(-1.38, -0.52, p);
      this.assassin.limbs.rightArm.pivot.rotation.x = THREE.MathUtils.lerp(-1.48, -0.42, p);
      this.assassin.limbs.leftArm.lowerPivot.rotation.x = -0.92;
      this.assassin.limbs.rightArm.lowerPivot.rotation.x = -0.96;
      this.assassin.limbs.leftLeg.pivot.rotation.x = 0.25;
      this.assassin.limbs.rightLeg.pivot.rotation.x = -0.22;
      this.assassin.limbs.leftLeg.lowerPivot.rotation.x = 0.48;
      this.assassin.limbs.rightLeg.lowerPivot.rotation.x = 0.36;

      if (driver) {
        const pullDist = THREE.MathUtils.lerp(0.78, 2.75, Math.min(1, p * 1.12));
        const arcY = p < 0.62 ? Math.sin((p / 0.62) * Math.PI) * 0.24 : 0;
        const fallT = THREE.MathUtils.clamp((p - 0.35) / 0.55, 0, 1);
        driver.position.set(
          car.position.x + sideX * pullDist - Math.sin(car.yaw) * p * 0.8,
          groundY + arcY,
          car.position.z + sideZ * pullDist - Math.cos(car.yaw) * p * 0.8,
        );
        driver.yaw = this.dampAngle(driver.yaw, car.yaw + Math.PI * 0.42, 8, rawDt);
        driver.rig.root.position.copy(driver.position);
        driver.rig.root.rotation.y = driver.yaw;
        driver.rig.bodyPivot.position.y = THREE.MathUtils.lerp(0.94, 0.24, fallT);
        driver.rig.bodyPivot.rotation.x = THREE.MathUtils.lerp(0, 1.38, fallT);
        driver.rig.bodyPivot.rotation.z = THREE.MathUtils.lerp(0, 0.36, fallT);
        driver.rig.spinePivot.rotation.y = -0.25 * fallT;
        driver.rig.leftArm.rotation.set(-1.75 + Math.sin(t * 14) * 0.28, 0, 0.68 * fallT);
        driver.rig.rightArm.rotation.set(-1.35 - Math.sin(t * 14) * 0.28, 0, -0.75 * fallT);
        driver.rig.leftForearm.rotation.x = -0.82;
        driver.rig.rightForearm.rotation.x = -0.95;
        driver.rig.leftKnee.rotation.x = 0.62 * fallT;
        driver.rig.rightKnee.rotation.x = 0.94 * fallT;
      }
    } else {
      const p = Math.min(1, (t - 1.45) / 0.6);
      const enterX = THREE.MathUtils.lerp(car.position.x + sideX * 1.82, car.position.x + sideX * 0.62, p);
      const enterZ = THREE.MathUtils.lerp(car.position.z + sideZ * 1.82, car.position.z + sideZ * 0.62, p);
      this.playerPos.set(enterX, groundY, enterZ);
      this.assassin.root.position.copy(this.playerPos);
      this.assassin.pelvis.position.y = 0.9;
      this.assassin.waistPivot.rotation.y = THREE.MathUtils.lerp(-0.45, 0.12, p);
      this.assassin.torsoPivot.rotation.x = THREE.MathUtils.lerp(0.14, 0.34, p);
      this.assassin.limbs.leftArm.pivot.rotation.x = -0.45;
      this.assassin.limbs.rightArm.pivot.rotation.x = -0.45;
      this.assassin.limbs.leftArm.lowerPivot.rotation.x = -0.5;
      this.assassin.limbs.rightArm.lowerPivot.rotation.x = -0.5;
      this.assassin.limbs.leftLeg.lowerPivot.rotation.x = 0.3;
      this.assassin.limbs.rightLeg.lowerPivot.rotation.x = 0.65;

      if (driver) {
        // Thrown driver begins push-up recovery right on the asphalt
        driver.knockdownTimer = 1.65;
        driver.alertState = 'fleeing';
        driver.alertTimer = 14;
      }
    }

    const camSideX = sideX * 4.4 - Math.sin(car.yaw) * 2.4;
    const camSideZ = sideZ * 4.4 - Math.cos(car.yaw) * 2.4;
    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(
      car.position.x + camSideX,
      groundY + 2.05,
      car.position.z + camSideZ,
    );
    this.camera.lookAt(car.position.x + sideX * 1.2, groundY + 1.05, car.position.z + sideZ * 1.2);

    if (t >= 2.05) {
      this.activeCinematic = 'none';
      this.carjackCar = null;
      this.carjackNpc = null;
      this.assassin.pelvis.position.set(0, 0.94, 0);
      this.assassin.pelvis.rotation.set(0, 0, 0);
      this.assassin.waistPivot.rotation.set(0, 0, 0);
      this.assassin.torsoPivot.rotation.set(0, 0, 0);
      this.assassin.chestPivot.rotation.set(0, 0, 0);
      this.assassin.limbs.leftArm.pivot.rotation.set(0, 0, 0);
      this.assassin.limbs.rightArm.pivot.rotation.set(0, 0, 0);
      this.assassin.limbs.leftArm.lowerPivot.rotation.set(0, 0, 0);
      this.assassin.limbs.rightArm.lowerPivot.rotation.set(0, 0, 0);
      this.assassin.limbs.leftLeg.pivot.rotation.set(0, 0, 0);
      this.assassin.limbs.rightLeg.pivot.rotation.set(0, 0, 0);
      this.assassin.limbs.leftLeg.lowerPivot.rotation.set(0, 0, 0);
      this.assassin.limbs.rightLeg.lowerPivot.rotation.set(0, 0, 0);
      this.camera.fov = 58;
      this.camera.updateProjectionMatrix();
      this.enterVehicle(car);
      this.requestPointerLock();
    }
  }

  private getTalkCandidate(): TalkTargetInfo | null {
    if (this.activeVehicle) return null;
    let bestNpc: NpcEntity | null = null;
    let bestD = 3.8;
    for (const npc of this.npcs) {
      if (npc.alertState === 'eliminated' || npc.alertState === 'combat') continue;
      const d = npc.position.distanceTo(this.playerPos);
      if (d < bestD) {
        bestD = d;
        bestNpc = npc;
      }
    }
    if (!bestNpc) return null;
    return {
      id: bestNpc.id,
      name: bestNpc.name,
      role: bestNpc.role,
      zone: this.getCurrentZoneName(),
      voiceName: bestNpc.voiceName,
    };
  }

  private getGroundHeightAt(x: number, z: number, refY = this.playerPos.y): number {
    let bestY = this.currentMap === 'sky' ? -45 : 0;
    if (this.currentMap === 'coast' && this.oceanShoreZ !== null && z > this.oceanShoreZ + 2) {
      bestY = -0.22;
    }
    for (const w of this.walkables) {
      if (x >= w.minX && x <= w.maxX && z >= w.minZ && z <= w.maxZ) {
        let y = w.yStart;
        if (w.axis === 'z') {
          const t = (z - w.minZ) / Math.max(0.001, w.maxZ - w.minZ);
          y = THREE.MathUtils.lerp(w.yStart, w.yEnd, t);
        } else if (w.axis === 'x') {
          const t = (x - w.minX) / Math.max(0.001, w.maxX - w.minX);
          y = THREE.MathUtils.lerp(w.yStart, w.yEnd, t);
        }
        if (y <= refY + 1.15 && y > bestY) bestY = y;
      }
    }
    return bestY;
  }

  private getHotelFloor(): HotelFloor {
    if (this.playerPos.y >= 22.8) return 6;
    if (this.playerPos.y >= 18.0) return 5;
    if (this.playerPos.y >= 13.2) return 4;
    if (this.playerPos.y >= 8.4) return 3;
    if (this.playerPos.y >= 3.8) return 2;
    return 1;
  }

  private getCurrentZoneName(): string {
    if (
      this.currentMap === 'city' &&
      this.playerPos.x >= -38 &&
      this.playerPos.x <= -14 &&
      this.playerPos.z >= -100 &&
      this.playerPos.z <= -69
    ) {
      const f = this.getHotelFloor();
      if (f === 6) return 'Hotel Vex 6F Helipad Rooftop';
      if (f === 5) return 'Hotel Vex 5F Observatory Lounge';
      if (f === 4) return 'Hotel Vex 4F VIP Penthouses';
      if (f === 3) return 'Hotel Vex 3F Sky Lounge & Gym';
      if (f === 2) return 'Hotel Vex 2F Executive Suites';
    }
    for (const z of this.zones) {
      if (
        this.playerPos.x >= z.minX &&
        this.playerPos.x <= z.maxX &&
        this.playerPos.z >= z.minZ &&
        this.playerPos.z <= z.maxZ
      ) {
        return z.name;
      }
    }
    if (this.currentMap === 'coast') return 'Solstice Coastline';
    if (this.currentMap === 'sky') return 'Aether Sky City';
    if (this.currentMap === 'prison') return 'Blackrock Federal Prison';
    if (this.currentMap === 'plane_incident') return 'Flight 409 · Cabin';
    return 'Outer City Boulevard';
  }

  private getSilenceWitnessCandidate(): NpcEntity | null {
    if (this.activeVehicle || this.activeCinematic !== 'none') return null;
    let best: NpcEntity | null = null;
    let bestScore = Infinity;
    for (const npc of this.npcs) {
      if (npc.alertState === 'eliminated' || npc.disposed) continue;
      if (
        npc.alertState !== 'calling_police' &&
        npc.alertState !== 'staring' &&
        npc.alertState !== 'suspicious'
      ) {
        continue;
      }
      const dist = npc.position.distanceTo(this.playerPos);
      if (dist <= 3.1) {
        const score =
          dist - (npc.alertState === 'calling_police' ? 1.2 : 0.4);
        if (score < bestScore) {
          bestScore = score;
          best = npc;
        }
      }
    }
    return best;
  }

  private getStealthKillCandidate(): NpcEntity | null {
    if (this.activeVehicle) return null;
    for (const npc of this.npcs) {
      if (npc.alertState === 'eliminated' || npc.disposed) continue;
      const dist = npc.position.distanceTo(this.playerPos);
      if (
        dist <= 2.65 &&
        npc.alertState !== 'combat' &&
        npc.alertState !== 'threaten'
      ) {
        return npc;
      }
    }
    return null;
  }

  private startSilenceCinematic(npc: NpcEntity) {
    let nearestDump: DumpsterSpec | null = null;
    let bestD = Infinity;
    for (const d of this.dumpsters) {
      const dist = d.position.distanceTo(npc.position);
      if (dist < bestD) {
        bestD = dist;
        nearestDump = d;
      }
    }

    this.activeCinematic = 'silence_kill';
    this.cinematicTimer = 0;
    this.silenceNpc = npc;
    this.silenceDumpster = nearestDump;
    this.silenceStartPos.copy(npc.position);
    if (nearestDump) {
      this.silenceDumpStandPos.set(
        nearestDump.position.x + Math.sin(nearestDump.yaw) * 1.45,
        this.getGroundHeightAt(
          nearestDump.position.x + Math.sin(nearestDump.yaw) * 1.45,
          nearestDump.position.z + Math.cos(nearestDump.yaw) * 1.45,
        ),
        nearestDump.position.z + Math.cos(nearestDump.yaw) * 1.45,
      );
    } else {
      this.silenceDumpStandPos.copy(npc.position);
    }
    this.silenceShotFired = false;
    this.silenceDumped = false;
    this.silenceLidClosed = false;

    this.crouchToggled = false;
    this.keys.clear();
    this.weaponWheelOpen = false;
    this.appearanceMenuOpen = false;

    npc.rig.phoneMesh.visible = false;
    npc.rig.posterMesh.visible = false;
    npc.rig.alertRing.visible = false;
    npc.rig.muzzleFlash.visible = false;
    npc.suspicion = 0;
    npc.callTimer = 0;
    npc.alertState = 'eliminated';

    setAssassinWeaponVisual(this.assassin, 'pistol');
    this.sound.playMuffledStruggle();
    this.speakNpc(npc, 'npc_muffled');

    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
    this.emitSnapshot();
  }

  private performPrimaryAttack() {
    if (this.attackCooldown > 0 || this.activeCinematic !== 'none') return;

    if (this.equippedConsumable) {
      this.consumeEquippedItem();
      return;
    }

    const silenceTarget = this.getSilenceWitnessCandidate();
    if (silenceTarget) {
      this.startSilenceCinematic(silenceTarget);
      return;
    }

    if (this.equippedWeapon === 'phone') {
      this.togglePhone(true);
      return;
    }

    if (this.equippedWeapon === 'lockpick') {
      if (
        !this.hotelVex.suite204Door.unlocked &&
        this.playerPos.distanceTo(this.hotelVex.suite204Door.doorPos) < 2.8
      ) {
        this.lockpickTarget = 'hotel_204';
        this.lockpickCar = null;
        this.lockpickHouse = null;
        this.lockpickMinigameOpen = true;
        this.keys.clear();
        if (document.pointerLockElement) {
          document.exitPointerLock?.();
        }
        this.emitSnapshot();
        return;
      }
      const nearHouse = this.houses.find(
        (h) => !h.unlocked && this.playerPos.distanceTo(h.doorPos) < 2.8,
      );
      if (nearHouse) {
        this.lockpickTarget = 'house';
        this.lockpickHouse = nearHouse;
        this.lockpickCar = null;
        this.lockpickMinigameOpen = true;
        this.keys.clear();
        if (document.pointerLockElement) {
          document.exitPointerLock?.();
        }
        this.emitSnapshot();
        return;
      }
      const nearCar = this.getNearestVehicle(4.0);
      if (nearCar && nearCar.locked) {
        nearCar.speed = 0;
        nearCar.isNpcTraffic = false;
        nearCar.driverModel.visible = false;
        this.lockpickTarget = 'car';
        this.lockpickCar = nearCar;
        this.lockpickHouse = null;
        this.lockpickMinigameOpen = true;
        this.keys.clear();
        if (document.pointerLockElement) {
          document.exitPointerLock?.();
        }
        this.emitSnapshot();
      }
      return;
    }

    if (this.equippedWeapon === 'pistol') {
      this.fireFirearm(false);
      return;
    }
    if (this.equippedWeapon === 'shotgun') {
      this.fireFirearm(true);
      return;
    }

    const bothArmsSevered =
      this.limbs.leftArm.condition === 'severed' &&
      this.limbs.rightArm.condition === 'severed';
    this.attackCooldown = bothArmsSevered ? 0.65 : 0.36;
    this.attackAnim = 1.0;
    this.attackCombo = (this.attackCombo + 1) % 2;

    const stealthTarget = this.getStealthKillCandidate();
    if (stealthTarget && this.equippedWeapon !== 'unarmed') {
      _v1.subVectors(stealthTarget.position, this.playerPos).setY(0);
      const hitDir =
        _v1.lengthSq() > 0.001
          ? _v1.clone().normalize()
          : new THREE.Vector3(Math.sin(this.playerYaw), 0, Math.cos(this.playerYaw));
      if (this.realismMode === 'new' && this.equippedWeapon === 'blades') {
        const stealthDist = Math.max(0.5, _v1.length());
        const aimedZone = this.determineMeleeHitZone(stealthTarget, stealthDist);
        const zone: NpcHitZone =
          aimedZone === 'leftArm' ||
          aimedZone === 'rightArm' ||
          aimedZone === 'leftLeg' ||
          aimedZone === 'rightLeg'
            ? aimedZone
            : 'neck';
        const stealthDmg =
          zone === 'neck' ? 42 : zone === 'leftArm' || zone === 'rightArm' ? 30 : 34;
        this.damageNpc(stealthTarget, stealthDmg, true, hitDir, 'blade', zone);
        this.sound.playStealthKill();
        if (stealthDist > 0.8) {
          _v1.normalize().multiplyScalar(0.5);
          this.playerPos.add(_v1);
        }
        this.health = Math.min(this.maxHealth, this.health + 12);
        return;
      }
      this.eliminateNpc(stealthTarget, true, hitDir);
      this.sound.playStealthKill();
      if (_v1.length() > 0.8) {
        _v1.normalize().multiplyScalar(0.5);
        this.playerPos.add(_v1);
      }
      this.health = Math.min(this.maxHealth, this.health + 12);
      return;
    }

    this.sound.playSlash();

    const forwardDir = _v1.set(
      Math.sin(this.playerYaw),
      0,
      Math.cos(this.playerYaw),
    );
    const prisonStrengthBonus =
      this.currentMap === 'prison' ? 1 + (this.prisonNeeds.strength / 100) * 0.8 : 1;
    const dmg = Math.round(
      (this.equippedWeapon === 'unarmed' ? 26 : bothArmsSevered ? 24 : 52) *
        prisonStrengthBonus,
    );

    // Check melee shattering nearby storefront glass or parked car glass!
    for (const glass of this.destructibleGlass) {
      if (glass.shattered) continue;
      if (glass.center.distanceTo(this.playerPos) < 2.9) {
        this.shatterGlassPane(glass);
      }
    }
    for (const car of this.vehicles) {
      if (car.position.distanceTo(this.playerPos) < 2.8) {
        if (car.isNpcTraffic) {
          car.isNpcTraffic = false;
          car.speed = 0;
          car.driverModel.visible = false;
        }
        this.damageVehicleAt(car, 9, 'glass');
      }
    }

    const hitKind: 'blade' | 'blunt' =
      this.equippedWeapon === 'blades' ? 'blade' : 'blunt';

    for (const npc of this.npcs) {
      if (npc.alertState === 'eliminated') continue;
      _v2.subVectors(npc.position, this.playerPos);
      const dy = Math.abs(_v2.y);
      _v2.y = 0;
      const dist = _v2.length();
      if (dist <= 2.75 && dy < 1.8) {
        _v2.normalize();
        if (forwardDir.dot(_v2) > 0.15 || dist < 1.35) {
          if (this.realismMode === 'new' && hitKind === 'blade') {
            const zone = this.determineMeleeHitZone(npc, dist);
            const zoneDmg =
              npc.isThroatCollapsed
                ? 95
                : zone === 'head'
                  ? Math.round(dmg * 1.75)
                  : zone === 'neck'
                    ? 40
                    : zone === 'leftArm' || zone === 'rightArm'
                      ? 28
                      : zone === 'leftLeg' || zone === 'rightLeg'
                        ? 30
                        : 38;
            this.damageNpc(npc, zoneDmg, false, _v2.clone(), 'blade', zone);
          } else {
            this.damageNpc(npc, dmg, true, _v2.clone(), hitKind, 'torso');
          }
        }
      }
    }
  }

  private fireFirearm(isShotgun: boolean) {
    if (
      this.limbs.leftArm.condition === 'severed' &&
      this.limbs.rightArm.condition === 'severed'
    ) {
      return;
    }
    this.attackCooldown = isShotgun ? 0.78 : 0.28;
    this.attackAnim = 0.65;

    if (isShotgun) {
      this.sound.playShotgunBlast(0);
      this.startleNearbyBirds(this.playerPos, 24);
      // Loud gunfire alerts nearby NPCs to sound without granting wanted stars (rain muffles range)
      const shotHearingRadius = 28 * WEATHER_CONFIGS[this.weather].hearingMult;
      for (const npc of this.npcs) {
        if (npc.alertState === 'eliminated') continue;
        const dist = npc.position.distanceTo(this.playerPos);
        if (dist > shotHearingRadius) continue;
        if ((npc.role === 'civilian' || npc.role === 'collector' || npc.role === 'poor') && npc.alertState !== 'fleeing') {
          npc.alertState = 'fleeing';
          npc.alertTimer = 14;
        } else if (
          (npc.role === 'guard' || npc.role === 'heavy' || npc.role === 'target') &&
          (npc.alertState === 'neutral' || npc.alertState === 'patrol')
        ) {
          npc.alertState = 'suspicious';
          npc.lastKnownPlayerPos = this.playerPos.clone();
          npc.alertTimer = 10;
        }
      }
    } else {
      // Silenced 9mm: completely silent, alerts zero NPCs!
      this.sound.playPistolShot(0);
    }

    const origin = this.playerPos.clone().add(new THREE.Vector3(0, 1.44, 0));
    const baseDir = new THREE.Vector3();
    this.camera.getWorldDirection(baseDir);
    baseDir.normalize();

    const pellets = isShotgun ? 5 : 1;
    for (let i = 0; i < pellets; i++) {
      const dir = baseDir.clone();
      if (isShotgun) {
        dir.x += (Math.random() - 0.5) * 0.14;
        dir.y += (Math.random() - 0.5) * 0.08;
        dir.z += (Math.random() - 0.5) * 0.14;
        dir.normalize();
      }
      const mesh = new THREE.Mesh(this.bulletGeo, this.playerBulletMat);
      mesh.position.copy(origin);
      this.scene.add(mesh);

      const weaponBonus = this.suitRewardClaimed ? 1.35 : 1.0;
      this.projectiles.push({
        mesh,
        position: origin.clone(),
        velocity: dir.multiplyScalar(isShotgun ? 44 : 52),
        fromPlayer: true,
        isSilent: !isShotgun,
        damage: Math.round((isShotgun ? 34 : 58) * weaponBonus),
        life: isShotgun ? 0.9 : 1.6,
      });
    }
  }

  private throwKunai() {
    if (this.kunaiCooldown > 0 || this.phase !== 'playing') return;
    if (
      this.limbs.leftArm.condition === 'severed' &&
      this.limbs.rightArm.condition === 'severed'
    ) {
      return;
    }

    this.kunaiCooldown = 1.1;
    this.attackAnim = 0.7;
    this.sound.playKunaiThrow();

    const origin = this.playerPos.clone().add(new THREE.Vector3(0, 1.42, 0));
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    dir.normalize();

    const mesh = new THREE.Mesh(this.kunaiGeo, this.kunaiMat);
    mesh.position.copy(origin);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      position: origin,
      velocity: dir.multiplyScalar(42),
      fromPlayer: true,
      isSilent: true,
      isBlade: true,
      damage: 64,
      life: 2.2,
    });
  }

  /**
   * Returns living NPCs who actually have line-of-sight visual confirmation of the kill.
   */
  private getKillWitnesses(
    victim: NpcEntity,
    killPos: THREE.Vector3,
  ): NpcEntity[] {
    const witnesses: NpcEntity[] = [];
    const eyeA = new THREE.Vector3();
    const targetB = new THREE.Vector3(killPos.x, killPos.y + 1.1, killPos.z);
    const toKill = new THREE.Vector3();
    const npcFwd = new THREE.Vector3();

    const weatherCfg = WEATHER_CONFIGS[this.weather];
    const witnessRange = 34 * weatherCfg.sightMult;
    const closePeripheralRange = 9.5 * weatherCfg.sightMult;

    for (const npc of this.npcs) {
      if (npc === victim || npc.alertState === 'eliminated') continue;
      const dist = npc.position.distanceTo(killPos);
      if (dist > witnessRange) continue;

      toKill.subVectors(killPos, npc.position).setY(0);
      const len = toKill.length();
      if (len > 0.01) toKill.divideScalar(len);

      npcFwd.set(Math.sin(npc.yaw), 0, Math.cos(npc.yaw));
      const facingKill =
        npcFwd.dot(toKill) > 0.08 || dist <= closePeripheralRange;
      if (!facingKill) continue;

      eyeA.set(npc.position.x, npc.position.y + 1.52, npc.position.z);
      if (this.hasLineOfSight(eyeA, targetB)) {
        witnesses.push(npc);
      }
    }
    return witnesses;
  }

  /**
   * Grants wanted stars and triggers witness panic ONLY when someone actually witnesses a kill!
   */
  private onKillWitnessed(witnesses: NpcEntity[], killPos: THREE.Vector3) {
    this.wantedLevel = Math.min(3, this.wantedLevel + 1);
    const isNewMode = this.realismMode === 'new';

    for (const npc of witnesses) {
      const dist = npc.position.distanceTo(killPos);
      if (
        npc.role === 'civilian' ||
        (isNewMode &&
          (npc.role === 'collector' ||
            npc.role === 'poor' ||
            npc.role === 'gentleman'))
      ) {
        npc.alertState = 'fleeing';
        npc.alertTimer = 18;
        if (isNewMode) {
          npc.witnessPhase = 'shock_stop';
          npc.witnessPhaseTimer = 0.65;
          npc.witnessFocusPos = killPos.clone();
          npc.chatPartnerId = null;
          npc.chatTimer = 0;
          npc.targetPosterId = null;
          npc.rig.posterMesh.visible = false;
        }
        if (dist < 28) {
          this.speakNpc(
            npc,
            Math.random() > 0.5 ? 'civ_panic_1' : 'civ_panic_2',
          );
        }
      } else if (npc.role === 'clerk') {
        if (npc.storeClerkArchetype === 'threaten') {
          npc.alertState = dist < 14 ? 'threaten' : 'cowering';
          npc.rig.weaponGroup.visible = true;
          npc.alertTimer = 16;
          this.speakNpc(npc, 'clerk_threat');
        } else {
          npc.alertState = dist < 12 ? 'cowering' : 'fleeing';
          if (isNewMode && npc.alertState === 'fleeing') {
            npc.witnessPhase = 'shock_stop';
            npc.witnessPhaseTimer = 0.6;
            npc.witnessFocusPos = killPos.clone();
          }
          npc.alertTimer = 16;
          this.speakNpc(npc, 'clerk_beg');
        }
      } else {
        npc.alertState = 'combat';
        npc.lastKnownPlayerPos = this.playerPos.clone();
        npc.alertTimer = 14;
        this.speakNpc(
          npc,
          npc.role === 'target' ? 'target_panic' : 'guard_combat_1',
        );
      }
    }

    // Guards near shouting witnesses also rally to the witness call
    for (const other of this.npcs) {
      if (other.alertState === 'eliminated') continue;
      if (
        other.role !== 'guard' &&
        other.role !== 'heavy' &&
        other.role !== 'target'
      ) {
        continue;
      }
      if (witnesses.includes(other)) continue;
      if (
        witnesses.some((w) => w.position.distanceTo(other.position) < 22) &&
        (other.alertState === 'neutral' || other.alertState === 'patrol')
      ) {
        other.alertState = 'suspicious';
        other.lastKnownPlayerPos = this.playerPos.clone();
        other.alertTimer = 12;
      }
    }
  }

  private determineMeleeHitZone(npc: NpcEntity, dist: number): NpcHitZone {
    this.camera.getWorldDirection(_camDir);
    const eyeHeight = this.crouchToggled ? 0.92 : 1.38;
    const aimY = eyeHeight + _camDir.y * Math.min(2.4, Math.max(0.85, dist)) * 1.15;
    const rayTipX = this.playerPos.x + _camDir.x * dist;
    const rayTipZ = this.playerPos.z + _camDir.z * dist;
    const dx = rayTipX - npc.position.x;
    const dz = rayTipZ - npc.position.z;
    const localX = dx * Math.cos(npc.yaw) - dz * Math.sin(npc.yaw);

    if (aimY >= 1.62) return 'head';
    if (aimY >= 1.35) return 'neck';
    if (aimY >= 0.85) {
      if (localX > 0.13) return 'leftArm';
      if (localX < -0.13) return 'rightArm';
      if (this.attackCombo === 1 && Math.abs(localX) > 0.08) {
        return localX >= 0 ? 'leftArm' : 'rightArm';
      }
      return 'torso';
    }
    return localX >= 0 ? 'leftLeg' : 'rightLeg';
  }

  private determineProjectileHitZone(
    npc: NpcEntity,
    impactPos: THREE.Vector3,
  ): NpcHitZone {
    const relY = impactPos.y - npc.position.y;
    const dx = impactPos.x - npc.position.x;
    const dz = impactPos.z - npc.position.z;
    const localX = dx * Math.cos(npc.yaw) - dz * Math.sin(npc.yaw);

    if (relY >= 1.56) return 'head';
    if (relY >= 1.36) return 'neck';
    if (relY >= 0.86) {
      if (localX > 0.14) return 'leftArm';
      if (localX < -0.14) return 'rightArm';
      return 'torso';
    }
    return localX >= 0 ? 'leftLeg' : 'rightLeg';
  }

  private severNpcArm(
    npc: NpcEntity,
    side: 'left' | 'right',
    hitDir?: THREE.Vector3,
  ) {
    if (npc.severedArm === side) return;
    npc.severedArm = side;
    if (side === 'left') {
      npc.rig.leftForearm.visible = false;
      npc.rig.leftArmStump.visible = true;
      npc.rig.wounds.leftArm.visible = true;
      if (npc.rig.phoneMesh.visible) {
        npc.rig.phoneMesh.visible = false;
        npc.callTimer = 0;
      }
    } else {
      npc.rig.rightForearm.visible = false;
      npc.rig.rightArmStump.visible = true;
      npc.rig.wounds.rightArm.visible = true;
      if (npc.rig.weaponGroup.visible || npc.rig.posterMesh.visible || npc.rig.heldBag?.visible) {
        this.dropNpcHeldProps(npc);
      }
      if (npc.rig.weaponGroup.visible) {
        npc.rig.weaponGroup.visible = false;
      }
    }

    const sideSign = side === 'left' ? 1 : -1;
    const shoulderWorld = new THREE.Vector3(
      npc.position.x + Math.cos(npc.yaw) * sideSign * 0.25,
      npc.position.y + 1.15,
      npc.position.z - Math.sin(npc.yaw) * sideSign * 0.25,
    );
    const armDebris = createSeveredNpcArmDebris(this.textures, sideSign);
    armDebris.position.copy(shoulderWorld);
    this.scene.add(armDebris);
    const pushDir = hitDir ? hitDir.clone() : new THREE.Vector3(Math.cos(npc.yaw) * sideSign, 0, -Math.sin(npc.yaw) * sideSign);
    this.debris.push({
      mesh: armDebris,
      velocity: new THREE.Vector3(
        pushDir.x * 2.2 + (Math.random() - 0.5) * 1.4,
        2.6 + Math.random() * 1.2,
        pushDir.z * 2.2 + (Math.random() - 0.5) * 1.4,
      ),
      angVel: new THREE.Vector3(
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 12,
      ),
      life: 16,
    });
    this.spawnBurst(shoulderWorld, 0x991b1b, 26, 4.4);
    this.spawnBloodPoolDecal(
      shoulderWorld.x,
      this.getGroundHeightAt(shoulderWorld.x, shoulderWorld.z, npc.position.y),
      shoulderWorld.z,
      0.62,
    );
  }

  private notifyWitnessesOfCrime(victim: NpcEntity, crimePos: THREE.Vector3) {
    if (victim.witnessTriggered) return;
    const witnesses = this.getKillWitnesses(victim, crimePos);
    if (witnesses.length > 0) {
      victim.witnessTriggered = true;
      this.onKillWitnessed(witnesses, crimePos);
    }
  }

  private damageNpc(
    npc: NpcEntity,
    amount: number,
    isStealth: boolean,
    hitDir?: THREE.Vector3,
    hitKind: 'blade' | 'firearm' | 'blunt' = 'blunt',
    hitZone: NpcHitZone = 'torso',
    impactSpeedOverride?: number,
  ) {
    if (npc.alertState === 'eliminated') return;
    npc.health -= amount;
    npc.lastHitZone = hitZone;

    const isNewMode = this.realismMode === 'new';
    const hitHeight =
      hitZone === 'head'
        ? 1.66
        : hitZone === 'neck'
          ? 1.46
          : hitZone === 'leftLeg' || hitZone === 'rightLeg'
            ? 0.58
            : 1.22;
    this.spawnBurst(
      npc.position.clone().add(new THREE.Vector3(0, hitHeight, 0)),
      0xdc2626,
      hitZone === 'neck' ? 22 : 14,
      hitZone === 'neck' ? 3.8 : 3.2,
    );

    if (isNewMode && hitKind !== 'blunt') {
      if (!npc.wounds) {
        npc.wounds = {
          neck: false,
          torso: false,
          leftArm: false,
          rightArm: false,
          leftLeg: false,
          rightLeg: false,
        };
      }
      if (hitZone !== 'head') {
        npc.wounds[hitZone] = true;
        npc.rig.wounds[hitZone].visible = true;
      }
      npc.lastBleedIsStealth = isStealth;
      npc.lastBleedHitDir = hitDir ? hitDir.clone() : null;
      npc.bleedDecalAccum = Math.max(npc.bleedDecalAccum ?? 0, 0.35);

      if (hitZone === 'neck') {
        npc.isThroatCollapsed = true;
        npc.throatCollapseProgress = Math.max(npc.throatCollapseProgress ?? 0, 0.04);
        npc.activeGrabZone = 'neck';
        npc.woundGrabTimer = 6.0;
        npc.bleedRate = Math.max(
          npc.bleedRate ?? 0,
          hitKind === 'blade' ? 36 : 26,
        );
        npc.rig.weaponGroup.visible = false;
        npc.rig.phoneMesh.visible = false;
        npc.rig.posterMesh.visible = false;
        this.spawnBloodPoolDecal(
          npc.position.x,
          this.getGroundHeightAt(npc.position.x, npc.position.z, npc.position.y),
          npc.position.z,
          0.65,
        );
        this.notifyWitnessesOfCrime(npc, npc.position);
      } else if (hitZone === 'leftArm' || hitZone === 'rightArm') {
        if (hitKind === 'blade' && !npc.severedArm) {
          this.severNpcArm(
            npc,
            hitZone === 'leftArm' ? 'left' : 'right',
            hitDir,
          );
          npc.bleedRate = Math.max(npc.bleedRate ?? 0, 19);
          npc.activeGrabZone = hitZone;
          npc.woundGrabTimer = 6.5;
          this.notifyWitnessesOfCrime(npc, npc.position);
        } else {
          npc.bleedRate = Math.max(npc.bleedRate ?? 0, 9.5);
          npc.activeGrabZone = hitZone;
          npc.woundGrabTimer = 2.6;
        }
      } else if (hitZone === 'torso') {
        npc.bleedRate = Math.max(npc.bleedRate ?? 0, hitKind === 'blade' ? 9.5 : 8.5);
        npc.activeGrabZone = 'torso';
        npc.woundGrabTimer = 2.0;
      } else if (hitZone === 'leftLeg' || hitZone === 'rightLeg') {
        npc.bleedRate = Math.max(npc.bleedRate ?? 0, 7.2);
        npc.activeGrabZone = hitZone;
        npc.woundGrabTimer = 1.9;
      }
    }

    if (npc.health <= 0) {
      this.eliminateNpc(npc, isStealth, hitDir, impactSpeedOverride);
    } else {
      if (isNewMode) {
        npc.hitFlinchTimer = 0.36;
        const shouldKnockdown =
          hitKind === 'blunt' &&
          ((impactSpeedOverride !== undefined && impactSpeedOverride >= 4.5) ||
            (isStealth && amount >= 24 && Math.random() < 0.5) ||
            (!isStealth && amount < 45));
        if (shouldKnockdown) {
          const imp = hitDir
            ? hitDir.clone().setY(0).normalize()
            : new THREE.Vector3(-Math.sin(npc.yaw), 0, -Math.cos(npc.yaw));
          const impSpeed = THREE.MathUtils.clamp(
            impactSpeedOverride !== undefined ? impactSpeedOverride * 0.88 : amount * 0.22,
            3.2,
            14.5,
          );
          const liftY =
            impactSpeedOverride !== undefined
              ? THREE.MathUtils.clamp(impactSpeedOverride * 0.28, 1.2, 4.8)
              : amount >= 34
                ? 2.2
                : 0.3;
          const impulseVel = new THREE.Vector3(imp.x * impSpeed, liftY, imp.z * impSpeed);
          if (npc.euphoria) {
            applyEuphoriaImpulse(npc.euphoria, impulseVel, hitHeight, npc.yaw);
          } else {
            npc.euphoria = createEuphoriaState({
              worldVel: impulseVel,
              impactDir: imp,
              impactSpeed: impSpeed,
              hitHeight,
              characterYaw: npc.yaw,
              recoverIfAlive: true,
              woundBias: npc.activeGrabZone ?? null,
              severedArm: npc.severedArm ?? null,
              startAirborne: liftY > 1.2,
            });
          }
          npc.knockdownTimer = 0;
        }
      }
      // Non-lethal hit: wounded NPC reacts, NO wanted stars until a kill or fatal maiming is witnessed!
      if (npc.isThroatCollapsed) {
        npc.alertState = 'cowering';
      } else if (npc.severedArm === 'right') {
        npc.alertState = 'fleeing';
        npc.witnessPhase = 'sprint';
        this.speakNpc(npc, npc.role === 'target' ? 'target_panic' : 'civ_panic_1');
      } else if (npc.role === 'civilian' || npc.role === 'collector' || npc.role === 'poor' || npc.role === 'gentleman') {
        npc.alertState = 'fleeing';
        npc.witnessPhase = 'sprint';
        this.speakNpc(npc, 'civ_panic_1');
      } else if (npc.role === 'clerk' && npc.storeClerkArchetype === 'beg') {
        npc.alertState = 'fleeing';
        npc.witnessPhase = 'sprint';
        this.speakNpc(npc, 'clerk_beg');
      } else {
        npc.alertState = 'combat';
        if (npc.role === 'clerk') {
          npc.rig.weaponGroup.visible = true;
        }
        npc.lastKnownPlayerPos = this.playerPos.clone();
        npc.alertTimer = 12;
        this.speakNpc(
          npc,
          npc.role === 'target'
            ? 'target_panic'
            : npc.role === 'clerk'
              ? 'clerk_threat'
              : 'guard_combat_1',
        );
      }

      // Loud shots/impacts alert nearby guards with LOS, suppressed shots do NOT!
      if (!isStealth) {
        for (const other of this.npcs) {
          if (other === npc || other.alertState === 'eliminated') continue;
          if (
            (other.role === 'guard' || other.role === 'heavy') &&
            other.position.distanceTo(npc.position) < 18 &&
            (other.alertState === 'neutral' || other.alertState === 'patrol')
          ) {
            other.alertState = 'suspicious';
            other.lastKnownPlayerPos = this.playerPos.clone();
            other.alertTimer = 10;
          }
        }
      }
    }
  }

  private eliminateNpc(
    npc: NpcEntity,
    isStealth: boolean,
    hitDir?: THREE.Vector3,
    impactSpeedOverride?: number,
  ) {
    npc.health = 0;
    npc.bleedRate = 0;
    npc.alertState = 'eliminated';
    npc.deathTimer = npc.isThroatCollapsed ? 0.65 : 0.001;
    npc.ragdollSeed = Math.random() > 0.5 ? 1 : -1;
    npc.rig.alertRing.visible = false;
    npc.rig.muzzleFlash.visible = false;

    const kb = hitDir
      ? hitDir.clone().setY(0).normalize()
      : new THREE.Vector3().subVectors(npc.position, this.playerPos).setY(0).normalize();
    const npcFwd = new THREE.Vector3(Math.sin(npc.yaw), 0, Math.cos(npc.yaw));
    // Tip backward if hit in front, forward if hit from behind
    npc.ragdollFallDir = npcFwd.dot(kb) < 0 ? -1 : 1;
    npc.ragdollVel.copy(kb).multiplyScalar(npc.isThroatCollapsed ? 0.5 : isStealth ? 2.4 : 4.6);

    if (this.realismMode === 'new') {
      const zone = npc.lastHitZone ?? 'torso';
      const hitH = npc.isThroatCollapsed
        ? 0.48
        : zone === 'head'
          ? 1.66
          : zone === 'neck'
            ? 1.46
            : zone === 'leftLeg' || zone === 'rightLeg'
              ? 0.56
              : 1.22;
      const impSpeed =
        impactSpeedOverride !== undefined
          ? THREE.MathUtils.clamp(impactSpeedOverride * 0.92, 4.0, 18.0)
          : npc.isThroatCollapsed
            ? 1.1
            : isStealth
              ? 3.1
              : 5.4;
      const liftY =
        impactSpeedOverride !== undefined
          ? THREE.MathUtils.clamp(impactSpeedOverride * 0.34, 1.5, 6.2)
          : zone === 'head'
            ? 1.1
            : 0.45;
      const worldVel = new THREE.Vector3(kb.x * impSpeed, liftY, kb.z * impSpeed);
      if (npc.euphoria) {
        npc.euphoria.recoverIfAlive = false;
        npc.euphoria.woundBias = npc.activeGrabZone ?? zone;
        npc.euphoria.severedArm = npc.severedArm ?? null;
        applyEuphoriaImpulse(npc.euphoria, worldVel, hitH, npc.yaw);
      } else {
        npc.euphoria = createEuphoriaState({
          worldVel,
          impactDir: kb,
          impactSpeed: impSpeed,
          hitHeight: hitH,
          characterYaw: npc.yaw,
          pelvisY: npc.isThroatCollapsed ? 0.28 : 0.94,
          recoverIfAlive: false,
          woundBias: npc.activeGrabZone ?? zone,
          severedArm: npc.severedArm ?? null,
          startAirborne: liftY > 1.2,
        });
        if (npc.isThroatCollapsed) {
          npc.euphoria.pitch = 0.88;
          npc.euphoria.roll = 0.25;
          npc.euphoria.phase = 'impact_writhe';
        }
      }
    }

    this.spawnBurst(
      npc.position.clone().add(new THREE.Vector3(0, 1.2, 0)),
      0xb91c1c,
      20,
      3.4,
    );

    // Witness check: wanted stars ONLY appear if another living NPC witnesses the kill!
    if (!npc.witnessTriggered) {
      const witnesses = this.getKillWitnesses(npc, npc.position);
      if (witnesses.length > 0) {
        npc.witnessTriggered = true;
        this.onKillWitnessed(witnesses, npc.position);
      }
    }

    const dist = npc.position.distanceTo(this.playerPos);
    if (!isStealth && dist < 24 && npc.role !== 'civilian') {
      this.sound.speak('guard_down', { npcId: npc.id, distance: dist, pan: 0 });
    } else {
      this.sound.speak(
        Math.random() > 0.5 ? 'assassin_kill_1' : 'assassin_kill_2',
      );
    }

    const totalTargets = this.npcs.filter((n) => n.role === 'target').length;
    const targetsAlive = this.npcs.filter(
      (n) => n.role === 'target' && n.alertState !== 'eliminated',
    ).length;

    if (totalTargets > 0 && targetsAlive === 0) {
      this.phase = 'victory';
      this.sound.speak('assassin_victory', { force: true });
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      this.emitSnapshot();
    } else if (this.currentMap === 'plane_incident') {
      const marshalsAlive = this.npcs.filter(
        (n) => n.role === 'marshal' && n.alertState !== 'eliminated',
      ).length;
      if (marshalsAlive === 0) {
        this.wantedLevel = 0;
        this.hasPlaneTicketTo = null;
        this.sound.playJetFlyover();
        this.switchMap('city', new THREE.Vector3(140, 0.14, 14));
      }
    }
  }

  private speakNpc(npc: NpcEntity, lineId: string) {
    const dist = npc.position.distanceTo(this.playerPos);
    if (dist > 50) return;
    _v1.subVectors(npc.position, this.playerPos).setY(0);
    _right.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
    const pan =
      _v1.lengthSq() > 0.01
        ? THREE.MathUtils.clamp(_v1.normalize().dot(_right), -0.88, 0.88)
        : 0;
    this.sound.speak(lineId, { npcId: npc.id, distance: dist, pan });
  }

  private hasLineOfSight(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const steps = 12;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = THREE.MathUtils.lerp(a.x, b.x, t);
      const py = THREE.MathUtils.lerp(a.y, b.y, t);
      const pz = THREE.MathUtils.lerp(a.z, b.z, t);
      for (const c of this.colliders) {
        const minY = c.minY ?? 0;
        if (
          c.height > 1.6 &&
          py >= minY &&
          py <= c.height &&
          px >= c.minX &&
          px <= c.maxX &&
          pz >= c.minZ &&
          pz <= c.maxZ
        ) {
          return false;
        }
      }
    }
    return true;
  }

  private resolveCircleCollisionsWithNormal(
    pos: THREE.Vector3,
    radius: number,
  ): EuphoriaWallCollisionResult {
    let maxPen = 0;
    let sumNx = 0;
    let sumNz = 0;
    const prevX = pos.x;
    const prevZ = pos.z;

    pos.x = THREE.MathUtils.clamp(pos.x, this.mapBounds.minX, this.mapBounds.maxX);
    pos.z = THREE.MathUtils.clamp(pos.z, this.mapBounds.minZ, this.mapBounds.maxZ);
    if (pos.x < prevX) {
      maxPen = Math.max(maxPen, prevX - pos.x);
      sumNx -= 1;
    } else if (pos.x > prevX) {
      maxPen = Math.max(maxPen, pos.x - prevX);
      sumNx += 1;
    }
    if (pos.z < prevZ) {
      maxPen = Math.max(maxPen, prevZ - pos.z);
      sumNz -= 1;
    } else if (pos.z > prevZ) {
      maxPen = Math.max(maxPen, pos.z - prevZ);
      sumNz += 1;
    }

    for (const c of this.colliders) {
      const minY = c.minY ?? 0;
      if (c.height < 0) continue;
      if (pos.y + 1.6 < minY) continue;
      if (pos.y >= c.height - 0.15) continue;

      const closestX = THREE.MathUtils.clamp(pos.x, c.minX, c.maxX);
      const closestZ = THREE.MathUtils.clamp(pos.z, c.minZ, c.maxZ);
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          const nux = dx / dist;
          const nuz = dz / dist;
          maxPen = Math.max(maxPen, push);
          pos.x += nux * push;
          pos.z += nuz * push;
          sumNx += nux * push;
          sumNz += nuz * push;
        } else {
          const penL = Math.abs(pos.x - c.minX);
          const penR = Math.abs(c.maxX - pos.x);
          const penT = Math.abs(pos.z - c.minZ);
          const penB = Math.abs(c.maxZ - pos.z);
          const m = Math.min(penL, penR, penT, penB);
          maxPen = Math.max(maxPen, m);
          if (m === penL) {
            pos.x = c.minX - radius;
            sumNx -= 1;
          } else if (m === penR) {
            pos.x = c.maxX + radius;
            sumNx += 1;
          } else if (m === penT) {
            pos.z = c.minZ - radius;
            sumNz -= 1;
          } else {
            pos.z = c.maxZ + radius;
            sumNz += 1;
          }
        }
      }
    }

    const len = Math.hypot(sumNx, sumNz);
    return {
      pen: maxPen,
      nx: len > 0.0001 ? sumNx / len : 0,
      nz: len > 0.0001 ? sumNz / len : 0,
    };
  }

  private resolveCircleCollisions(pos: THREE.Vector3, radius: number): number {
    return this.resolveCircleCollisionsWithNormal(pos, radius).pen;
  }

  private handleEuphoriaWallImpact(
    worldPos: THREE.Vector3,
    nx: number,
    nz: number,
    impactSpeed: number,
    heavyBlood: boolean,
  ) {
    if (impactSpeed < 2.2) return;
    const hitPt = new THREE.Vector3(
      worldPos.x - nx * 0.25,
      worldPos.y + 0.92,
      worldPos.z - nz * 0.25,
    );
    if (heavyBlood || impactSpeed > 4.6) {
      this.sound.playBodySplatGore();
      this.spawnBurst(hitPt, 0x991b1b, 26, 4.4);
      this.spawnBurst(hitPt, 0xdc2626, 14, 3.2);
      const floorY = this.getGroundHeightAt(worldPos.x, worldPos.z, worldPos.y);
      this.spawnBloodPoolDecal(
        worldPos.x - nx * 0.2,
        floorY,
        worldPos.z - nz * 0.2,
        0.72,
      );
    } else {
      this.sound.playPunchImpact();
    }
  }

  private updateDynamicLights() {
    if (this.pointLightPool.length === 0 || this.lightAnchors.length === 0) {
      return;
    }
    const sorted = this.lightAnchors
      .map((a) => ({
        a,
        dSq:
          (a.x - this.playerPos.x) * (a.x - this.playerPos.x) +
          (a.z - this.playerPos.z) * (a.z - this.playerPos.z),
      }))
      .sort((u, v) => u.dSq - v.dSq);

    for (let i = 0; i < this.pointLightPool.length; i++) {
      const pl = this.pointLightPool[i];
      const item = sorted[i];
      if (!item) {
        pl.intensity = 0;
        continue;
      }
      pl.position.set(item.a.x, item.a.y, item.a.z);
      pl.color.setHex(item.a.color);
      pl.intensity = item.a.intensity;
      pl.distance = item.a.distance;
    }
  }

  private startLoop() {
    const tick = () => {
      if (this.disposed) return;
      try {
        const rawDt = Math.min(0.05, this.clock.getDelta());
        this.update(rawDt);
        this.renderer.render(this.scene, this.camera);
      } catch (err) {
        console.error('Render loop frame error:', err);
      }

      if (this.disposed) return;
      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };
    tick();
  }

  private afterDraw(cb: () => void) {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private triggerWasted(
    reasonKey: 'crash' | 'combat' | 'fall' | 'fall_high' | 'plane_explosion',
  ) {
    if (this.isRagdoll) return;
    this.isRagdoll = true;
    this.ragdollProgress = 0;
    this.ragdollSeed = Math.random() > 0.5 ? 1 : -1;
    this.deathReasonKey = reasonKey;
    this.planeCameraFrozen =
      reasonKey === 'plane_explosion' || reasonKey === 'fall' || reasonKey === 'fall_high';
    this.keys.clear();
    this.resetVirtualInputs();
    this.isMouseDragging = false;
    this.pointerLocked = false;
    this.health = 0;
    this.weaponWheelOpen = false;
    this.appearanceMenuOpen = false;
    this.lockpickMinigameOpen = false;
    this.lockpickCar = null;
    this.smashCar = null;
    this.hotelRoomMenuOpen = false;
    this.elevatorMenuOpen = false;
    this.elevatorRiding = false;
    this.elevatorPhase = 'idle';
    this.phoneOpen = false;
    this.ticketKioskOpen = false;
    this.policeMenuOpen = false;
    this.supermarketOpen = false;
    this.activeCinematic = 'none';
    this.conversationActive = false;
    this.activeTalkNpcId = null;

    let crashEjectVel: THREE.Vector3 | null = null;
    if (this.activeVehicle) {
      const car = this.activeVehicle;
      if (reasonKey === 'crash') {
        const sp = Math.max(8, Math.abs(car.speed)) * 0.62;
        crashEjectVel = new THREE.Vector3(
          Math.sin(car.yaw) * sp,
          4.2,
          Math.cos(car.yaw) * sp,
        );
      }
      this.playerPos.set(
        car.position.x + Math.cos(car.yaw) * 1.6,
        this.getGroundHeightAt(car.position.x, car.position.z),
        car.position.z - Math.sin(car.yaw) * 1.6,
      );
      this.activeVehicle = null;
      this.assassin.root.visible = true;
    }

    if (this.realismMode === 'new' && !this.planeCameraFrozen) {
      this.playerKnockdownRagdoll = false;
      const worldVel = crashEjectVel
        ? crashEjectVel
        : this.playerLastHitVel.lengthSq() > 0.04
          ? this.playerLastHitVel.clone()
          : new THREE.Vector3(
              -Math.sin(this.playerYaw) * 3.8,
              0.8,
              -Math.cos(this.playerYaw) * 3.8,
            );
      if (this.playerEuphoria) {
        this.playerEuphoria.recoverIfAlive = false;
        if (!this.rolloverInjuriesShown) {
          applyEuphoriaImpulse(this.playerEuphoria, worldVel, this.playerLastHitHeight, this.playerYaw);
        }
      } else {
        this.playerEuphoria = createEuphoriaState({
          worldVel,
          impactSpeed: Math.max(3.6, worldVel.length()),
          hitHeight: this.playerLastHitHeight,
          characterYaw: this.playerYaw,
          recoverIfAlive: false,
          startAirborne: worldVel.y > 1.2 && !this.rolloverInjuriesShown,
        });
        if (this.rolloverInjuriesShown) {
          this.playerEuphoria.phase = 'impact_writhe';
          this.playerEuphoria.pitch = -1.42;
          this.playerEuphoria.pelvisY = 0.24;
          this.playerEuphoria.woundBias = 'torso';
          this.playerEuphoria.consciousness = 0.45;
          this.rolloverInjuriesShown = false;
        }
      }
    }

    this.phase = 'defeat';
    try {
      this.sound.setSupermarketMusic(false);
      this.sound.playDeathWasted();
    } catch {
      // ignore audio error on death
    }
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } catch {
      // ignore pointer lock exit error
    }
    this.emitSnapshot();
  }

  private triggerPlaneCrashExplosion() {
    if (this.activeCinematic === 'plane_crash_wasted' || this.isRagdoll) return;
    this.planeIntegrity = 0;
    this.planeExploded = false;
    this.activeCinematic = 'plane_crash_wasted';
    this.cinematicTimer = 0;
    this.keys.clear();
    this.sound.playPlaneExplosion();
    this.sound.speak('plane_breach', { force: true });
    this.assassin.root.visible = false;

    if (!this.severedHeadRig) {
      const rig = createSeveredHeadWithSpineRig(this.textures);
      rig.group.position.set(
        this.playerPos.x * 0.4,
        1.7,
        this.playerPos.z - 2.6,
      );
      this.scene.add(rig.group);
      this.severedHeadRig = rig;
    }
    this.spawnBurst(
      new THREE.Vector3(this.playerPos.x, 1.5, this.playerPos.z - 2.2),
      0xf97316,
      54,
      8.5,
    );
    this.spawnBurst(
      new THREE.Vector3(this.playerPos.x, 1.8, this.playerPos.z - 1.4),
      0xfef08a,
      36,
      6.4,
    );
    this.emitSnapshot();
  }

  private updateIntro(rawDt: number) {
    const { playerCar, policeCar, policeCar2, policeCar3, garbageTruck } =
      this.getIntroVehicles();
    if (!playerCar) {
      this.phase = 'briefing';
      this.emitSnapshot();
      return;
    }

    this.introTime += rawDt;
    const t = this.introTime;

    const flashCruiser = (pc: DriveableVehicleSpec | undefined, phaseOffset: number) => {
      if (!pc?.lightbarRed || !pc?.lightbarBlue) return;
      const redOn = Math.floor(t * 10 + phaseOffset) % 2 === 0;
      (pc.lightbarRed.material as THREE.MeshStandardMaterial).emissiveIntensity =
        redOn ? 3.5 : 0.2;
      (pc.lightbarBlue.material as THREE.MeshStandardMaterial).emissiveIntensity =
        redOn ? 0.2 : 3.5;
    };
    flashCruiser(policeCar, 0);
    flashCruiser(policeCar2, 1);
    flashCruiser(policeCar3, 0);

    if (this.introCrashTime < 0) {
      // Player speeds north down Downtown Central Avenue toward north crash wall (z = -114.5)
      const speedPhase =
        t < 5.15
          ? 23.5
          : THREE.MathUtils.lerp(25, 38, Math.min(1, (t - 5.15) / 1.55));
      playerCar.speed = speedPhase;
      playerCar.position.z -= playerCar.speed * rawDt;
      playerCar.root.position.copy(playerCar.position);
      playerCar.root.rotation.y = playerCar.yaw;
      for (const w of playerCar.wheels) {
        w.rotation.x += (playerCar.speed * rawDt) / 0.34;
      }
      playerCar.steeringWheel.rotation.z = Math.sin(t * 2.5) * 0.08;
      this.playerPos.copy(playerCar.position);
      this.updateDynamicLights();

      const movePursuer = (
        pc: DriveableVehicleSpec | undefined,
        x: number,
        z: number,
        yaw = Math.PI,
      ) => {
        if (!pc) return;
        pc.position.set(x, 0.08, z);
        pc.yaw = yaw;
        pc.root.position.copy(pc.position);
        pc.root.rotation.y = pc.yaw;
        for (const w of pc.wheels) {
          w.rotation.x += (24 * rawDt) / 0.34;
        }
      };

      if (t < 1.5) {
        // Phase 1 (0 - 1.5s): Several police cruisers aggressively pursuing player
        playerCar.driverHands.visible = false;
        playerCar.driverModel.visible = true;
        playerCar.driverModel.position.set(0.36, 0.96, -0.18);
        playerCar.driverModel.rotation.set(0, 0, 0);

        movePursuer(policeCar, -2.4, playerCar.position.z + 10.4 - t * 0.5);
        movePursuer(policeCar2, 2.2, playerCar.position.z + 12.6 - t * 0.6);
        movePursuer(
          policeCar3,
          -0.6 + Math.sin(t * 2.1) * 0.35,
          playerCar.position.z + 19.8 - t * 0.8,
        );

        const p = t / 1.5;
        this.camera.position.set(
          playerCar.position.x - 3.8 + p * 1.1,
          2.05,
          playerCar.position.z + 21.5 - p * 3.5,
        );
        this.camera.lookAt(playerCar.position.x + 0.3, 1.05, playerCar.position.z + 2.5);
      } else if (t < 2.48) {
        // Phase 2 (1.5 - 2.48s): Window rolls down, player leans out & fires toward lead police officer's face
        const rollP = Math.min(1, (t - 1.5) / 0.42);
        const leanP = THREE.MathUtils.clamp((t - 1.72) / 0.42, 0, 1);
        if (playerCar.leftWindowPane) {
          playerCar.leftWindowPane.position.y = THREE.MathUtils.lerp(1.18, 0.72, rollP);
        }
        playerCar.driverModel.position.set(
          THREE.MathUtils.lerp(0.36, 0.92, leanP),
          THREE.MathUtils.lerp(0.96, 1.06, leanP),
          -0.16,
        );
        playerCar.driverModel.rotation.y = THREE.MathUtils.lerp(0, Math.PI * 0.88, leanP);
        playerCar.driverModel.rotation.z = THREE.MathUtils.lerp(0, -0.22, leanP);
        if (playerCar.driverPistol) playerCar.driverPistol.visible = leanP > 0.32;

        movePursuer(policeCar, -2.4, playerCar.position.z + 9.4);
        movePursuer(policeCar2, 2.2, playerCar.position.z + 11.4);
        movePursuer(policeCar3, -0.5, playerCar.position.z + 18.2);

        if (t >= 2.38 && !this.introShotFired) {
          this.introShotFired = true;
          this.sound.playPistolShot(0);
          this.sound.speak('intro_chase_shot', { force: true });
          this.spawnBurst(
            new THREE.Vector3(playerCar.position.x - 1.05, 1.24, playerCar.position.z + 0.55),
            0xfde047,
            10,
            2.6,
          );
        }

        // Camera outside driver window capturing window roll-down, player leaning out, and pursuing cops
        this.camera.position.set(
          playerCar.position.x - 2.65,
          1.48,
          playerCar.position.z - 2.15,
        );
        this.camera.lookAt(
          playerCar.position.x - 0.5,
          1.18,
          playerCar.position.z + 5.5,
        );
      } else if (t < 4.05) {
        // Phase 3 (2.48 - 4.05s): Camera shifts to officer's car!
        // Officer (head & body intact) clearly visible behind windshield as bullet pierces glass ->
        // leaves small bullet hole + cracks; blood sprays from officer's intact head & splatters slightly on glass!
        if (playerCar.driverPistol) playerCar.driverPistol.visible = false;
        movePursuer(policeCar, -2.4, playerCar.position.z + 9.4);
        movePursuer(policeCar2, 2.2, playerCar.position.z + 11.0);
        movePursuer(policeCar3, -0.5, playerCar.position.z + 17.5);

        if (policeCar) {
          const hitX = policeCar.position.x - 0.36;
          const hitY = 1.25;
          const hitZ = policeCar.position.z - 0.92;

          // Visible bullet passing toward & through the windshield
          if (this.introBulletMesh) {
            if (t < 2.74) {
              const bp = (t - 2.48) / 0.26;
              this.introBulletMesh.visible = true;
              this.introBulletMesh.position.set(
                hitX,
                THREE.MathUtils.lerp(1.24, hitY, bp),
                THREE.MathUtils.lerp(policeCar.position.z - 2.25, hitZ + 0.15, bp),
              );
            } else {
              this.introBulletMesh.visible = false;
            }
          }

          if (t >= 2.74 && !this.introBulletHit) {
            this.introBulletHit = true;
            // Windshield remains INTACT & VISIBLE; bloodDecal reveals small hole, radiating cracks & slight blood splatter!
            policeCar.windshield.visible = true;
            if (policeCar.bloodDecal) policeCar.bloodDecal.visible = true;
            this.sound.playGlassShatter();
            this.spawnBurst(new THREE.Vector3(hitX, hitY, hitZ), 0xe0f2fe, 10, 2.1);
            // Blood spray erupting inside the cab from the officer's intact head
            this.spawnBurst(
              new THREE.Vector3(hitX, hitY + 0.02, policeCar.position.z + 0.22),
              0x991b1b,
              36,
              3.5,
            );
          }

          // Subtle follow-up crimson spray inside cabin while officer's head tilts back intact
          if (t >= 2.74 && t < 3.45 && Math.random() < 0.38) {
            this.spawnBurst(
              new THREE.Vector3(hitX, hitY + 0.01, policeCar.position.z + 0.28),
              0x991b1b,
              4,
              2.2,
            );
          }

          if (this.introBulletHit && policeCar.driverHead) {
            policeCar.driverHead.rotation.x = THREE.MathUtils.damp(
              policeCar.driverHead.rotation.x,
              -0.32,
              12,
              rawDt,
            );
            policeCar.driverHead.rotation.y = THREE.MathUtils.damp(
              policeCar.driverHead.rotation.y,
              0.22,
              12,
              rawDt,
            );
            policeCar.driverHead.rotation.z = THREE.MathUtils.damp(
              policeCar.driverHead.rotation.z,
              -0.34,
              12,
              rawDt,
            );
          }

          // Close-up camera right ahead of the officer's windshield framing officer's intact head, face & body
          this.camera.position.set(
            policeCar.position.x - 0.38,
            1.37,
            policeCar.position.z - 2.38,
          );
          this.camera.lookAt(
            policeCar.position.x - 0.34,
            1.23,
            policeCar.position.z + 0.16,
          );
        }
      } else if (t < 5.25) {
        // Phase 4 (4.05 - 5.25s): Shot officer's cruiser veers toward the other police car & collides;
        // Player pulls back in, rolls window up, and turns forward!
        if (this.introBulletMesh) this.introBulletMesh.visible = false;
        const veerP = (t - 4.05) / 1.2;

        // Player pulls back inside and turns forward
        playerCar.driverModel.position.x = THREE.MathUtils.damp(
          playerCar.driverModel.position.x,
          0.36,
          9,
          rawDt,
        );
        playerCar.driverModel.position.y = THREE.MathUtils.damp(
          playerCar.driverModel.position.y,
          0.96,
          9,
          rawDt,
        );
        playerCar.driverModel.rotation.y = THREE.MathUtils.damp(
          playerCar.driverModel.rotation.y,
          0,
          9,
          rawDt,
        );
        playerCar.driverModel.rotation.z = THREE.MathUtils.damp(
          playerCar.driverModel.rotation.z,
          0,
          9,
          rawDt,
        );
        if (playerCar.leftWindowPane) {
          playerCar.leftWindowPane.position.y = THREE.MathUtils.lerp(0.72, 1.18, Math.min(1, veerP * 1.4));
        }

        if (policeCar && policeCar2) {
          if (!this.introPoliceCrashed) {
            policeCar.position.x += rawDt * 6.8;
            policeCar.position.z -= rawDt * 18.5;
            policeCar.yaw = Math.PI - veerP * 0.68;
            policeCar.root.position.copy(policeCar.position);
            policeCar.root.rotation.y = policeCar.yaw;

            policeCar2.position.z -= rawDt * 19.0;
            policeCar2.root.position.copy(policeCar2.position);

            if (veerP >= 0.52) {
              this.introPoliceCrashed = true;
              // Keep shot officer's bullet-holed windshield intact & visible through the collision!
              policeCar.windshieldBroken = true;
              policeCar.windshield.visible = true;
              this.damageVehicleAt(policeCar, 18, 'front');
              this.damageVehicleAt(policeCar2, 19, 'front');
              this.sound.playMetalCrash(0.95);
              this.spawnBurst(
                new THREE.Vector3(
                  (policeCar.position.x + policeCar2.position.x) * 0.5,
                  1.05,
                  policeCar.position.z - 0.8,
                ),
                0xfbbf24,
                36,
                5.8,
              );
            }
          } else {
            // Both crashed police cruisers skid & spin out together while cruiser 3 swerves past
            policeCar.position.x += rawDt * 2.2;
            policeCar.position.z -= rawDt * 8.5;
            policeCar.yaw -= rawDt * 0.85;
            policeCar.root.position.copy(policeCar.position);
            policeCar.root.rotation.y = policeCar.yaw;

            policeCar2.position.x += rawDt * 3.0;
            policeCar2.position.z -= rawDt * 7.8;
            policeCar2.yaw += rawDt * 0.95;
            policeCar2.root.position.copy(policeCar2.position);
            policeCar2.root.rotation.y = policeCar2.yaw;
          }
        }

        if (policeCar3) {
          policeCar3.position.x -= rawDt * 2.5;
          policeCar3.position.z -= rawDt * 17.0;
          policeCar3.yaw = Math.PI + Math.min(0.25, veerP * 0.25);
          policeCar3.root.position.copy(policeCar3.position);
          policeCar3.root.rotation.y = policeCar3.yaw;
        }

        if (t < 4.78 && policeCar && policeCar2) {
          // Show police car veering into and slamming the other police car
          this.camera.position.set(
            policeCar2.position.x + 4.4,
            2.15,
            policeCar2.position.z - 5.2,
          );
          this.camera.lookAt(
            (policeCar.position.x + policeCar2.position.x) * 0.5,
            1.15,
            policeCar.position.z,
          );
        } else {
          // Cut to player finishing turning around inside cab right before shifting to First-Person!
          this.camera.position.set(
            playerCar.position.x - 1.15,
            1.38,
            playerCar.position.z - 2.95,
          );
          this.camera.lookAt(playerCar.position.x - 0.34, 1.2, playerCar.position.z);
        }
      } else {
        // Phase 5 (5.25s+): Perspective shifts to First-Person; hurtling toward the concrete wall!
        // A garbage truck suddenly appears, crashing into the player & knocking them away from the wall!
        playerCar.driverModel.visible = false;
        playerCar.driverHands.visible = true;
        if (this.camera.fov !== 74) {
          this.camera.fov = 74;
          this.camera.updateProjectionMatrix();
        }
        this.camera.position.set(
          playerCar.position.x - 0.35,
          playerCar.position.y + 1.18,
          playerCar.position.z - 0.02,
        );
        this.camera.lookAt(
          playerCar.position.x - 0.35,
          playerCar.position.y + 1.06 + Math.sin(t * 16) * 0.009,
          playerCar.position.z - 28,
        );

        // Garbage truck suddenly bursts out from the east intersection right before the wall!
        if (garbageTruck && playerCar.position.z <= -79.5) {
          const truckP = THREE.MathUtils.clamp((-79.5 - playerCar.position.z) / 19.7, 0, 1);
          garbageTruck.position.x = THREE.MathUtils.lerp(22.0, -1.2, truckP);
          garbageTruck.position.z = THREE.MathUtils.lerp(-100.8, -99.8, truckP);
          garbageTruck.yaw = THREE.MathUtils.lerp(-Math.PI / 2, -Math.PI * 0.56, truckP);
          garbageTruck.root.position.copy(garbageTruck.position);
          garbageTruck.root.rotation.y = garbageTruck.yaw;
          for (const w of garbageTruck.wheels) {
            w.rotation.x += rawDt * 26;
          }
          if (!this.introTruckSaved && truckP > 0.22) {
            this.introTruckSaved = true;
            this.sound.playCarHorn();
          }
        }

        // Just before the concrete wall (z = -114.5), Garbage Truck T-bones player car at z = -99.2!
        if (playerCar.position.z <= -99.2) {
          this.introCrashTime = t;
          this.introShake = 0.92;
          playerCar.speed = 0;
          playerCar.driverHands.visible = true;
          this.damageVehicleAt(playerCar, 24, 'front');
          this.sound.playMetalCrash(1.0);
          this.spawnBurst(
            new THREE.Vector3(playerCar.position.x + 0.5, 1.1, -99.2),
            0xfbbf24,
            40,
            6.5,
          );
          this.sound.speak('intro_saved_p2', { force: true });
        }
      }
    } else {
      // Phase 6: First-person impact knocks the player sideways & away from the wall -> reveal partner inside Garbage Truck!
      const postT = t - this.introCrashTime;
      this.introShake = Math.max(0, this.introShake - rawDt * 1.35);
      const sx = (Math.random() - 0.5) * this.introShake * 0.34;
      const sy = (Math.random() - 0.5) * this.introShake * 0.34;

      const knockP = Math.min(1, postT / 0.72);
      const easeKnock = 1 - Math.pow(1 - knockP, 2);
      // Knock player car sideways (-X) and backward (+Z, AWAY from the z=-114.5 wall!)
      playerCar.position.x = THREE.MathUtils.lerp(-2.4, -6.2, easeKnock);
      playerCar.position.z = THREE.MathUtils.lerp(-99.2, -93.8, easeKnock);
      playerCar.yaw = THREE.MathUtils.lerp(Math.PI, Math.PI + 0.92, easeKnock);
      playerCar.root.position.copy(playerCar.position);
      playerCar.root.rotation.y = playerCar.yaw;

      if (garbageTruck) {
        garbageTruck.position.x = THREE.MathUtils.lerp(-1.2, -2.2, easeKnock);
        garbageTruck.position.z = THREE.MathUtils.lerp(-99.8, -98.6, easeKnock);
        garbageTruck.yaw = THREE.MathUtils.lerp(-Math.PI * 0.56, -Math.PI * 0.62, easeKnock);
        garbageTruck.root.position.copy(garbageTruck.position);
        garbageTruck.root.rotation.y = garbageTruck.yaw;
      }

      if (postT < 0.52) {
        // Stay inside shaking First-Person cabin while getting knocked off-course away from the wall
        playerCar.driverHands.visible = true;
        playerCar.driverModel.visible = false;
        const sinY = Math.sin(playerCar.yaw);
        const cosY = Math.cos(playerCar.yaw);
        const eyeX = playerCar.position.x + cosY * 0.35 + sx * 0.4;
        const eyeZ = playerCar.position.z - sinY * 0.35;
        this.camera.position.set(eyeX, playerCar.position.y + 1.18 + sy * 0.4, eyeZ);
        this.camera.lookAt(
          eyeX + sinY * 22,
          playerCar.position.y + 1.06 + sy * 0.25,
          eyeZ + cosY * 22,
        );
      } else {
        // Pull back to reveal the other player inside the Garbage Truck + player's knocked-away wrecked car
        playerCar.driverHands.visible = false;
        const pull = Math.min(1, (postT - 0.52) / 1.75);
        if (this.camera.fov !== 56) {
          this.camera.fov = 56;
          this.camera.updateProjectionMatrix();
        }
        const truckFocusX = garbageTruck ? garbageTruck.position.x : -2.2;
        const truckFocusZ = garbageTruck ? garbageTruck.position.z : -98.6;

        this.camera.position.set(
          THREE.MathUtils.lerp(playerCar.position.x - 1.2, truckFocusX + 5.6, pull) + sx,
          THREE.MathUtils.lerp(1.45, 2.7, pull) + sy,
          THREE.MathUtils.lerp(playerCar.position.z + 2.5, truckFocusZ + 8.8, pull),
        );
        this.camera.lookAt(
          THREE.MathUtils.lerp(playerCar.position.x, playerCar.position.x - 1.2, pull),
          1.38,
          THREE.MathUtils.lerp(playerCar.position.z, truckFocusZ - 1.2, pull),
        );
      }

      if (postT >= 2.7) {
        this.phase = 'briefing';
        this.emitSnapshot();
      }
    }
  }

  private update(rawDt: number) {
    // Slow-motion multiplier for 'G' Weapon Wheel, intro crash aftermath, or WASTED ragdoll
    const timeScale =
      this.phase === 'intro' && this.introCrashTime >= 0
        ? 0.32
        : this.isRagdoll
          ? 0.28
          : this.weaponWheelOpen
            ? 0.2
            : 1.0;
    const dt = rawDt * timeScale;
    this.totalTime += dt;
    this.drunkTimer = Math.max(0, this.drunkTimer - rawDt);
    this.inGameMinutes = (this.inGameMinutes + dt * 2.2) % (24 * 60);
    this.updateWeather(rawDt);
    this.updateBirds(dt);

    // Rain particles (only active & falling when rain/transition is visible)
    if (this.rainPoints.visible) {
      const fallSpeed = Math.max(8, this.currentRainSpeed);
      const rArr = this.rainPositions;
      for (let i = 0; i < rArr.length; i += 3) {
        rArr[i + 1] -= fallSpeed * dt;
        if (rArr[i + 1] < 0) {
          rArr[i] = this.playerPos.x + (Math.random() - 0.5) * 48;
          rArr[i + 1] = 18 + Math.random() * 5;
          rArr[i + 2] = this.playerPos.z + (Math.random() - 0.5) * 48;
        }
      }
      this.rainPoints.geometry.attributes.position.needsUpdate = true;
    }

    // Toppling Utility Poles animation
    for (const pole of this.utilityPoles) {
      if (pole.fallen && pole.fallAngle < Math.PI / 2 - 0.05) {
        pole.fallAngle = Math.min(Math.PI / 2 - 0.05, pole.fallAngle + dt * 3.8);
        pole.pivot.rotation.y = pole.fallYaw;
        pole.pivot.rotation.x = pole.fallAngle;
      }
    }

    // Debris (severed limbs & detached car parts)
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        this.debris.splice(i, 1);
        continue;
      }
      const floor = this.getGroundHeightAt(d.mesh.position.x, d.mesh.position.z, d.mesh.position.y);
      if (d.mesh.position.y > floor + 0.09) {
        d.velocity.y -= 15 * dt;
        d.mesh.position.addScaledVector(d.velocity, dt);
        d.mesh.rotation.x += d.angVel.x * dt;
        d.mesh.rotation.z += d.angVel.z * dt;
        if (d.mesh.position.y <= floor + 0.09) {
          d.mesh.position.y = floor + 0.09;
          d.velocity.multiplyScalar(0.25);
          d.velocity.y = 0;
          d.angVel.set(0, 0, 0);
        }
      }
    }

    // Particle Bursts
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.scene.remove(b.points);
        b.points.geometry.dispose();
        (b.points.material as THREE.Material).dispose();
        this.bursts.splice(i, 1);
        continue;
      }
      const posAttr = b.points.geometry.attributes.position;
      const arr = posAttr.array as Float32Array;
      for (let j = 0; j < arr.length; j += 3) {
        b.velocities[j + 1] -= 9.8 * dt;
        arr[j] += b.velocities[j] * dt;
        arr[j + 1] = Math.max(0.04, arr[j + 1] + b.velocities[j + 1] * dt);
        arr[j + 2] += b.velocities[j + 2] * dt;
      }
      posAttr.needsUpdate = true;
      (b.points.material as THREE.PointsMaterial).opacity = b.life / b.maxLife;
    }

    // Ragdoll state during WASTED screen (freeze upward explosion frame on plane_explosion!)
    if (this.isRagdoll) {
      if (this.planeCameraFrozen) {
        return;
      }
      this.ragdollProgress = Math.min(1, this.ragdollProgress + rawDt * 1.4);
      if (this.realismMode === 'new' && this.playerEuphoria) {
        stepEuphoriaSimulation(
          this.playerEuphoria,
          dt,
          this.playerPos,
          this.playerYaw,
          (x, z, y) => this.getGroundHeightAt(x, z, y),
          (pos, r) => this.resolveCircleCollisionsWithNormal(pos, r),
          (wp, nx, nz, spd) => this.handleEuphoriaWallImpact(wp, nx, nz, spd, true),
        );
        applyEuphoriaToAssassinRig(this.assassin, this.playerEuphoria);
        updateClothPhysics(
          this.assassin,
          Math.hypot(this.playerEuphoria.vel.x, this.playerEuphoria.vel.z),
          this.playerEuphoria.lLegX.theta,
          this.playerEuphoria.rLegX.theta,
          false,
          dt,
          0,
          0,
          true,
        );
      } else {
        applyRagdollPose(
          this.assassin,
          this.ragdollProgress,
          this.ragdollSeed,
          this.realismMode === 'new',
        );
        updateClothPhysics(
          this.assassin,
          0,
          0.22 * this.ragdollProgress,
          -0.18 * this.ragdollProgress,
          false,
          rawDt,
          0,
          0,
          true,
        );
      }
      this.assassin.root.position.copy(this.playerPos);
      this.camYaw += rawDt * 0.25;
      this.updateCamera(rawDt);
      return;
    }

    if (this.phase === 'intro') {
      this.updateIntro(rawDt);
      return;
    }

    if (this.phase === 'briefing') {
      // Hover camera framing BOTH the Garbage Truck and the knocked-away wrecked car on center-right
      const { playerCar, garbageTruck } = this.getIntroVehicles();
      const focusCar = garbageTruck ?? playerCar;
      if (playerCar && focusCar) {
        this.camera.position.set(
          focusCar.position.x + 5.8 + Math.sin(this.totalTime * 0.25) * 0.75,
          2.7,
          focusCar.position.z + 9.2,
        );
        this.camera.lookAt(
          playerCar.position.x - 1.4,
          1.35,
          focusCar.position.z - 1.4,
        );
        if (garbageTruck?.beaconMesh) {
          const pulse = 0.6 + 1.8 * Math.abs(Math.sin(this.totalTime * 6));
          (garbageTruck.beaconMesh.material as THREE.MeshStandardMaterial).emissiveIntensity = pulse;
        }
      } else {
        this.updateCamera(rawDt);
      }
      return;
    }

    if (this.phase !== 'playing') {
      this.updateCamera(rawDt);
      return;
    }

    this.elapsedSeconds += dt;
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.kunaiCooldown = Math.max(0, this.kunaiCooldown - dt);
    this.attackAnim = Math.max(0, this.attackAnim - dt * 3.4);
    this.playerFlinchTimer = Math.max(0, this.playerFlinchTimer - dt);

    if (this.activeCinematic === 'boutique_greet') {
      this.updateBoutiqueCinematic(rawDt);
      this.updateDynamicLights();
      this.sound.updateSpatialVoices(this.playerPos, this.camYaw, (npcId) => {
        if (npcId.startsWith('car_')) {
          return this.vehicles.find((v) => v.id === npcId)?.position ?? null;
        }
        const found = this.npcs.find((n) => n.id === npcId);
        return found ? found.position : null;
      });
      this.snapshotTimer += rawDt;
      if (this.snapshotTimer >= 0.08) {
        this.snapshotTimer = 0;
        this.emitSnapshot();
      }
      return;
    }

    if (this.activeCinematic === 'silence_kill') {
      this.updateSilenceCinematic(rawDt);
      this.updateDynamicLights();
      this.sound.updateSpatialVoices(this.playerPos, this.camYaw, (npcId) => {
        if (npcId.startsWith('car_')) {
          return this.vehicles.find((v) => v.id === npcId)?.position ?? null;
        }
        const found = this.npcs.find((n) => n.id === npcId);
        return found ? found.position : null;
      });
      this.snapshotTimer += rawDt;
      if (this.snapshotTimer >= 0.08) {
        this.snapshotTimer = 0;
        this.emitSnapshot();
      }
      return;
    }

    if (this.activeCinematic === 'smash_car_window') {
      this.updateSmashWindowCinematic(rawDt);
      this.updateDynamicLights();
      this.sound.updateSpatialVoices(this.playerPos, this.camYaw, (npcId) => {
        if (npcId.startsWith('car_') || npcId === 'police_cruiser') {
          return this.vehicles.find((v) => v.id === npcId)?.position ?? null;
        }
        const found = this.npcs.find((n) => n.id === npcId);
        return found ? found.position : null;
      });
      this.snapshotTimer += rawDt;
      if (this.snapshotTimer >= 0.08) {
        this.snapshotTimer = 0;
        this.emitSnapshot();
      }
      return;
    }

    if (this.activeCinematic === 'hotel_checkin') {
      this.updateHotelCheckinCinematic(rawDt);
      this.updateDynamicLights();
      this.sound.updateSpatialVoices(this.playerPos, this.camYaw, (npcId) => {
        if (npcId.startsWith('car_') || npcId === 'police_cruiser') {
          return this.vehicles.find((v) => v.id === npcId)?.position ?? null;
        }
        const found = this.npcs.find((n) => n.id === npcId);
        return found ? found.position : null;
      });
      this.snapshotTimer += rawDt;
      if (this.snapshotTimer >= 0.08) {
        this.snapshotTimer = 0;
        this.emitSnapshot();
      }
      return;
    }

    if (this.activeCinematic === 'bar_wine_serve') {
      this.updateBarWineCinematic(rawDt);
      this.updateDynamicLights();
      this.sound.updateSpatialVoices(this.playerPos, this.camYaw, (npcId) => {
        const found = this.npcs.find((n) => n.id === npcId);
        return found ? found.position : null;
      });
      this.snapshotTimer += rawDt;
      if (this.snapshotTimer >= 0.08) {
        this.snapshotTimer = 0;
        this.emitSnapshot();
      }
      return;
    }

    if (this.activeCinematic === 'deliver_wine') {
      this.updateDeliverWineCinematic(rawDt);
      this.updateDynamicLights();
      this.sound.updateSpatialVoices(this.playerPos, this.camYaw, (npcId) => {
        const found = this.npcs.find((n) => n.id === npcId);
        return found ? found.position : null;
      });
      this.snapshotTimer += rawDt;
      if (this.snapshotTimer >= 0.08) {
        this.snapshotTimer = 0;
        this.emitSnapshot();
      }
      return;
    }

    if (this.activeCinematic === 'plane_threat') {
      this.updatePlaneThreatCinematic(rawDt);
      this.updateDynamicLights();
      this.snapshotTimer += rawDt;
      if (this.snapshotTimer >= 0.08) {
        this.snapshotTimer = 0;
        this.emitSnapshot();
      }
      return;
    }

    if (this.activeCinematic === 'plane_crash_wasted') {
      this.updatePlaneCrashWastedCinematic(rawDt);
      this.updateDynamicLights();
      return;
    }

    if (this.activeCinematic === 'fall_plunge_wasted') {
      this.updateFallPlungeWastedCinematic(rawDt);
      this.updateDynamicLights();
      return;
    }

    if (this.activeCinematic === 'ocean_dump') {
      this.updateOceanDumpCinematic(rawDt);
      this.updateDynamicLights();
      return;
    }

    if (this.activeCinematic === 'arrested_transfer') {
      this.updateArrestedTransferCinematic(rawDt);
      this.updateDynamicLights();
      return;
    }

    if (this.activeCinematic === 'carjack_pull_out') {
      this.updateCarjackCinematic(rawDt);
      this.updateDynamicLights();
      this.sound.updateSpatialVoices(this.playerPos, this.camYaw, (npcId) => {
        const found = this.npcs.find((n) => n.id === npcId);
        return found ? found.position : null;
      });
      this.snapshotTimer += rawDt;
      if (this.snapshotTimer >= 0.08) {
        this.snapshotTimer = 0;
        this.emitSnapshot();
      }
      return;
    }

    if (this.activeCinematic === 'car_rollover') {
      this.updateCarRolloverCinematic(rawDt);
      this.updateDynamicLights();
      this.snapshotTimer += rawDt;
      if (this.snapshotTimer >= 0.08) {
        this.snapshotTimer = 0;
        this.emitSnapshot();
      }
      return;
    }

    const inSupermarketNow =
      this.currentMap === 'city' &&
      this.phase === 'playing' &&
      !this.isRagdoll &&
      !this.activeVehicle &&
      (this.getCurrentZoneName().includes('SuperMart') ||
        this.getCurrentZoneName().includes('Corner Mart'));
    this.sound.setSupermarketMusic(inSupermarketNow);

    // Animate Hotel Vex Realistic Cabin Elevator & Sliding Double Doors
    if (this.elevatorRiding) {
      this.updateHotelElevatorAnimation(rawDt);
    }

    // Animate Coast Ocean Waves gently
    if (this.oceanWaterMesh && this.oceanBaseY) {
      const posAttr = this.oceanWaterMesh.geometry.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i);
        const vz = posAttr.getZ(i);
        const wave =
          Math.sin(vx * 0.16 + this.totalTime * 1.8) * 0.14 +
          Math.cos(vz * 0.22 + this.totalTime * 2.2) * 0.12;
        posAttr.setY(i, this.oceanBaseY[i] + wave);
      }
      posAttr.needsUpdate = true;
    }

    // Gradual Prison Life Needs tick
    if (this.currentMap === 'prison') {
      this.prisonNeeds.hunger = Math.max(0, this.prisonNeeds.hunger - dt * 0.32);
      this.prisonNeeds.energy = Math.max(0, this.prisonNeeds.energy - dt * 0.24);
      this.prisonNeeds.hygiene = Math.max(0, this.prisonNeeds.hygiene - dt * 0.22);
    }

    // Check Hotel Vex Lobby front-desk auto check-in cinematic on first visit
    if (
      this.currentMap === 'city' &&
      !this.hotelCheckinDone &&
      !this.activeVehicle &&
      this.playerPos.y < 3.5 &&
      this.playerPos.distanceTo(this.hotelVex.deskPos) < 3.6
    ) {
      this.startHotelCheckinCinematic();
      return;
    }

    // Check Atelier Vex Boutique entry (greeting cinematic + appearance option) and exit (WANTED posters!)
    const insideBoutique =
      this.currentMap === 'city' &&
      !this.activeVehicle &&
      this.playerPos.x >= -31.4 &&
      this.playerPos.x <= -16.6 &&
      this.playerPos.z >= 65.6 &&
      this.playerPos.z <= 78.4;

    if (insideBoutique && !this.boutiqueGreetingDone) {
      this.activeCinematic = 'boutique_greet';
      this.cinematicTimer = 0;
      this.boutiqueStylistGreeted = false;
      this.crouchToggled = false;
      this.keys.clear();
      this.weaponWheelOpen = false;
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
      this.sound.speak('assassin_greet', { force: true });
      this.emitSnapshot();
      return;
    }

    if (this.boutiqueGreetingDone && !insideBoutique && !this.postersTriggered) {
      this.triggerCityWantedPosters();
    }
    this.wasInsideBoutique = insideBoutique;

    this.updateRegeneration(dt);
    this.updateTrafficVehicles(dt);
    for (const v of this.vehicles) {
      if (v.beaconMesh) {
        const on = Math.floor(this.totalTime * 5) % 2 === 0;
        (v.beaconMesh.material as THREE.MeshStandardMaterial).emissiveIntensity =
          v === this.activeVehicle || v.isNpcTraffic ? (on ? 2.8 : 0.25) : 0.4;
      }
    }
    if (this.activeVehicle) {
      this.updateVehicleDriving(dt);
      if (this.activeVehicle.variant === 'garbage_truck') {
        const autoTrash = this.trashStops.find(
          (ts) => !ts.collected && ts.pos.distanceTo(this.activeVehicle!.position) < 2.9,
        );
        if (autoTrash) {
          this.collectTrashStop(autoTrash);
        }
      }
    } else {
      this.updatePlayer(dt);
    }
    this.updateRemotePlayers(rawDt);
    this.updateProjectiles(dt);
    this.updatePoliceResponse(dt);
    this.updateNpcs(dt);
    this.updateDynamicLights();

    this.sound.updateSpatialVoices(this.playerPos, this.camYaw, (npcId) => {
      if (npcId.startsWith('car_')) {
        return this.vehicles.find((v) => v.id === npcId)?.position ?? null;
      }
      const found = this.npcs.find((n) => n.id === npcId);
      return found ? found.position : null;
    });

    this.updateCamera(rawDt);
    this.keyLight.position.set(
      this.playerPos.x + 24,
      38,
      this.playerPos.z + 20,
    );
    this.keyLight.target.position.copy(this.playerPos);

    this.snapshotTimer += rawDt;
    if (this.snapshotTimer >= 0.08) {
      this.snapshotTimer = 0;
      this.emitSnapshot();
    }
  }

  private triggerCityWantedPosters() {
    this.postersTriggered = true;
    const workers = this.npcs.filter(
      (n) =>
        n.alertState !== 'eliminated' &&
        (n.isPosterWorker || (n.role === 'civilian' && !n.isBoutiqueResident)),
    );
    this.wantedPosters.forEach((slot, idx) => {
      const worker = workers[idx % Math.max(1, workers.length)];
      if (worker && !worker.targetPosterId) {
        worker.targetPosterId = slot.id;
        worker.posterHangTimer = 0;
        worker.rig.posterMesh.visible = true;
      }
    });
  }

  private updateBoutiqueCinematic(rawDt: number) {
    this.cinematicTimer += rawDt;
    const t = this.cinematicTimer;

    // Walk Assassin smoothly into center of Atelier Vex & wave hello
    const targetPos = _v1.set(-23.6, 0.14, 70.6);
    const toTarget = _v2.subVectors(targetPos, this.playerPos);
    toTarget.y = 0;
    const dist = toTarget.length();
    if (dist > 0.12) {
      toTarget.normalize();
      this.playerPos.addScaledVector(toTarget, Math.min(dist, 3.6 * rawDt));
      this.walkPhase += rawDt * 8;
    } else {
      this.walkPhase = THREE.MathUtils.damp(this.walkPhase, 0, 8, rawDt);
    }
    this.playerPos.y = this.getGroundHeightAt(this.playerPos.x, this.playerPos.z);

    const greetYaw = Math.atan2(-21.2 - this.playerPos.x, 74.2 - this.playerPos.z);
    this.playerYaw = this.dampAngle(this.playerYaw, greetYaw, 8, rawDt);
    this.assassin.root.position.copy(this.playerPos);
    this.assassin.root.rotation.y = this.playerYaw;

    const stride = dist > 0.12 ? Math.sin(this.walkPhase) * 0.45 : 0;
    this.assassin.limbs.leftLeg.pivot.rotation.x = stride;
    this.assassin.limbs.rightLeg.pivot.rotation.x = -stride;
    this.assassin.limbs.leftArm.pivot.rotation.x = -stride * 0.4;
    this.assassin.limbs.rightArm.pivot.rotation.x =
      -2.15 + Math.sin(t * 8.5) * 0.28;
    this.assassin.limbs.rightArm.pivot.rotation.z = -0.32;

    updateClothPhysics(
      this.assassin,
      dist > 0.12 ? 3.2 : 0,
      stride,
      -stride,
      false,
      rawDt,
      0,
      0,
      false,
    );

    // Boutique stylist & patrons face assassin and wave back
    this.npcs.forEach((npc, idx) => {
      if (!npc.isBoutiqueResident || npc.alertState === 'eliminated') return;
      _v3.subVectors(this.playerPos, npc.position).setY(0);
      if (_v3.lengthSq() > 0.01) {
        npc.yaw = this.dampAngle(
          npc.yaw,
          Math.atan2(_v3.x, _v3.z),
          8,
          rawDt,
        );
      }
      npc.rig.root.rotation.y = npc.yaw;
      npc.rig.leftLeg.rotation.x = 0;
      npc.rig.rightLeg.rotation.x = 0;
      npc.rig.leftArm.rotation.x = 0;
      npc.rig.rightArm.rotation.x = -1.95 + Math.sin(t * 7.5 + idx) * 0.25;
    });

    if (t >= 1.25 && !this.boutiqueStylistGreeted) {
      this.boutiqueStylistGreeted = true;
      const stylist = this.npcs.find((n) => n.id === 'boutique_stylist');
      if (stylist) {
        this.speakNpc(stylist, 'clerk_boutique');
      } else {
        this.sound.speak('clerk_boutique', { force: true });
      }
    }

    // Sweeping Atelier Vex interior cinematic shot
    const sweep = Math.min(1, t / 3.2);
    this.camera.fov = 54;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(
      THREE.MathUtils.lerp(-27.2, -21.2, sweep),
      THREE.MathUtils.lerp(2.15, 1.85, sweep),
      THREE.MathUtils.lerp(67.2, 68.4, sweep),
    );
    this.camera.lookAt(-23.0, 1.45, 72.4);

    if (t >= 3.25) {
      this.activeCinematic = 'none';
      this.boutiqueGreetingDone = true;
      this.assassin.limbs.rightArm.pivot.rotation.set(0, 0, 0);
      this.camera.fov = 58;
      this.camera.updateProjectionMatrix();
      this.toggleAppearanceMenu(true);
    }
  }

  private updateSilenceCinematic(rawDt: number) {
    this.cinematicTimer += rawDt;
    const t = this.cinematicTimer;
    const npc = this.silenceNpc;
    const dump = this.silenceDumpster;

    if (!npc) {
      this.activeCinematic = 'none';
      setAssassinWeaponVisual(this.assassin, this.equippedWeapon);
      return;
    }

    if (t < 1.15) {
      // Phase 1: Grab from behind, clamp left hand over victim's mouth, draw suppressed pistol
      const faceYaw = npc.yaw;
      const fwdX = Math.sin(faceYaw);
      const fwdZ = Math.cos(faceYaw);
      const behindGoal = _v1.set(
        this.silenceStartPos.x - fwdX * 0.44,
        this.silenceStartPos.y,
        this.silenceStartPos.z - fwdZ * 0.44,
      );
      this.playerPos.lerp(behindGoal, Math.min(1, rawDt * 12));
      this.playerYaw = this.dampAngle(this.playerYaw, faceYaw, 14, rawDt);

      this.assassin.root.position.copy(this.playerPos);
      this.assassin.root.rotation.y = this.playerYaw;
      this.assassin.limbs.leftArm.pivot.rotation.set(-1.72, 0, 0.56);
      this.assassin.limbs.rightArm.pivot.rotation.set(-1.35, 0, -0.15);
      this.assassin.limbs.leftLeg.pivot.rotation.x = 0.14;
      this.assassin.limbs.rightLeg.pivot.rotation.x = -0.18;

      npc.rig.root.position.copy(this.silenceStartPos);
      npc.rig.head.rotation.y = Math.sin(t * 24) * 0.16;
      npc.rig.leftArm.rotation.x = -1.15 + Math.sin(t * 16) * 0.2;
      npc.rig.rightArm.rotation.x = -1.15 - Math.sin(t * 16) * 0.2;

      this.camera.fov = 46;
      this.camera.updateProjectionMatrix();
      const sideX = Math.cos(faceYaw);
      const sideZ = -Math.sin(faceYaw);
      this.camera.position.set(
        this.silenceStartPos.x + sideX * 2.1 + fwdX * 1.1,
        this.silenceStartPos.y + 1.62,
        this.silenceStartPos.z + sideZ * 2.1 + fwdZ * 1.1,
      );
      this.camera.lookAt(
        this.silenceStartPos.x,
        this.silenceStartPos.y + 1.38,
        this.silenceStartPos.z,
      );
    } else if (t < 1.85) {
      // Phase 2: Suppressed shot & slump
      if (!this.silenceShotFired) {
        this.silenceShotFired = true;
        this.sound.playPistolShot(0);
        this.spawnBurst(
          this.silenceStartPos.clone().add(new THREE.Vector3(0, 1.48, 0)),
          0xb91c1c,
          24,
          3.4,
        );
      }
      const slump = (t - 1.15) / 0.7;
      applyNpcRagdollPose(npc.rig, slump * 0.85, 1, -1);
      this.assassin.limbs.leftArm.pivot.rotation.set(-0.4, 0, 0);
      this.assassin.limbs.rightArm.pivot.rotation.set(
        -1.35 + Math.max(0, 0.25 - slump) * 0.6,
        0,
        0,
      );
    } else if (t < 3.65) {
      // Phase 3: Carry / drag body to nearest dumpster & lift lid
      const moveT = (t - 1.85) / 1.8;
      this.playerPos.lerpVectors(
        this.silenceStartPos,
        this.silenceDumpStandPos,
        moveT,
      );
      this.playerPos.y = this.getGroundHeightAt(this.playerPos.x, this.playerPos.z);
      _v1.subVectors(this.silenceDumpStandPos, this.silenceStartPos).setY(0);
      if (_v1.lengthSq() > 0.02) {
        this.playerYaw = this.dampAngle(
          this.playerYaw,
          Math.atan2(_v1.x, _v1.z),
          10,
          rawDt,
        );
      }
      this.assassin.root.position.copy(this.playerPos);
      this.assassin.root.rotation.y = this.playerYaw;
      this.walkPhase += rawDt * 8.5;
      const stride = Math.sin(this.walkPhase) * 0.45;
      this.assassin.limbs.leftLeg.pivot.rotation.x = stride;
      this.assassin.limbs.rightLeg.pivot.rotation.x = -stride;
      this.assassin.limbs.leftArm.pivot.rotation.set(-0.95, 0, 0.1);
      this.assassin.limbs.rightArm.pivot.rotation.set(-0.95, 0, -0.1);

      npc.position.set(
        this.playerPos.x - Math.sin(this.playerYaw) * 0.48,
        this.playerPos.y,
        this.playerPos.z - Math.cos(this.playerYaw) * 0.48,
      );
      npc.rig.root.position.copy(npc.position);
      applyNpcRagdollPose(npc.rig, 0.9, 1, -1);

      if (dump && t >= 3.05) {
        const lidOpen = Math.min(1, (t - 3.05) / 0.45);
        dump.lidPivot.rotation.x = THREE.MathUtils.lerp(
          0,
          -Math.PI * 0.68,
          lidOpen,
        );
      }

      this.camera.fov = 54;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(
        this.playerPos.x + 3.2,
        this.playerPos.y + 2.1,
        this.playerPos.z + 3.4,
      );
      this.camera.lookAt(
        this.playerPos.x,
        this.playerPos.y + 1.1,
        this.playerPos.z,
      );
    } else {
      // Phase 4: Deposit body inside dumpster & slam lid shut
      if (!this.silenceDumped) {
        this.silenceDumped = true;
        npc.rig.root.visible = false;
        npc.disposed = true;
        this.sound.playDumpsterThud();
        if (dump) {
          this.spawnBurst(
            dump.position.clone().add(new THREE.Vector3(0, 1.2, 0)),
            0x64748b,
            14,
            2.4,
          );
        }
      }
      if (dump && t >= 3.95) {
        const closeT = Math.min(1, (t - 3.95) / 0.28);
        dump.lidPivot.rotation.x = THREE.MathUtils.lerp(
          -Math.PI * 0.68,
          0,
          closeT,
        );
      }
      if (t >= 4.2 && !this.silenceLidClosed) {
        this.silenceLidClosed = true;
        this.sound.playMetalCrash(0.45);
      }

      if (t >= 4.5) {
        if (dump) dump.lidPivot.rotation.x = 0;
        this.activeCinematic = 'none';
        const victimWasTarget = npc.role === 'target';
        this.silenceNpc = null;
        this.silenceDumpster = null;
        setAssassinWeaponVisual(this.assassin, this.equippedWeapon);
        this.assassin.limbs.leftArm.pivot.rotation.set(0, 0, 0);
        this.assassin.limbs.rightArm.pivot.rotation.set(0, 0, 0);
        this.camera.fov = 58;
        this.camera.updateProjectionMatrix();

        const targetsAlive = this.npcs.filter(
          (n) => n.role === 'target' && n.alertState !== 'eliminated',
        ).length;
        if (victimWasTarget && targetsAlive === 0) {
          this.phase = 'victory';
          this.sound.speak('assassin_victory', { force: true });
        } else {
          this.sound.speak('assassin_kill_2');
          this.requestPointerLock();
        }
        this.emitSnapshot();
      }
    }

    updateClothPhysics(
      this.assassin,
      t >= 1.85 && t < 3.65 ? 3.5 : 0,
      this.assassin.limbs.leftLeg.pivot.rotation.x,
      this.assassin.limbs.rightLeg.pivot.rotation.x,
      false,
      rawDt,
      0,
      0,
      false,
    );
  }

  private updateSmashWindowCinematic(rawDt: number) {
    this.cinematicTimer += rawDt;
    const t = this.cinematicTimer;
    const car = this.smashCar;
    if (!car) {
      this.activeCinematic = 'none';
      return;
    }

    const sideX = Math.cos(car.yaw);
    const sideZ = -Math.sin(car.yaw);
    const standPos = _v1.set(
      car.position.x + sideX * 1.48,
      this.getGroundHeightAt(
        car.position.x + sideX * 1.48,
        car.position.z + sideZ * 1.48,
      ),
      car.position.z + sideZ * 1.48,
    );
    this.playerPos.lerp(standPos, Math.min(1, rawDt * 12));
    this.playerYaw = this.dampAngle(
      this.playerYaw,
      car.yaw - Math.PI / 2,
      14,
      rawDt,
    );
    this.assassin.root.position.copy(this.playerPos);
    this.assassin.root.rotation.y = this.playerYaw;
    this.assassin.limbs.leftLeg.pivot.rotation.x = 0.08;
    this.assassin.limbs.rightLeg.pivot.rotation.x = -0.1;

    if (t < 0.65) {
      // Wind up and smash driver side window with right elbow/forearm
      if (t < 0.28) {
        const p = t / 0.28;
        this.assassin.limbs.rightArm.pivot.rotation.set(-0.35 + p * 0.75, 0, -0.45);
        this.assassin.limbs.leftArm.pivot.rotation.set(-0.3, 0, 0.2);
      } else {
        const p = Math.min(1, (t - 0.28) / 0.22);
        this.assassin.limbs.rightArm.pivot.rotation.set(
          0.4 - p * 2.05,
          0,
          -0.15,
        );
        this.assassin.limbs.leftArm.pivot.rotation.set(-0.45, 0, 0.15);
      }
      this.assassin.torsoPivot.rotation.x = 0.18;

      if (t >= 0.42 && !this.smashWindowBroken) {
        this.smashWindowBroken = true;
        car.sideWindowsBroken = true;
        car.sideWindows.visible = false;
        const winPos = new THREE.Vector3(
          car.position.x + sideX * 0.88,
          car.position.y + 1.18,
          car.position.z + sideZ * 0.88,
        );
        this.sound.playGlassShatter();
        this.sound.playCarAlarm();
        this.spawnBurst(winPos, 0xbae6fd, 28, 4.4);
        this.spawnBurst(winPos, 0xb91c1c, 16, 3.2);

        this.applyLimbTrauma('rightArm', 'fractured');
        if (this.health > 16) {
          this.health = Math.max(8, this.health - 14);
        } else {
          this.onPlayerHit(14);
        }

        // Breaking the window draws immediate attention and alerts nearby NPCs
        let sawBreakIn = false;
        for (const npc of this.npcs) {
          if (npc.alertState === 'eliminated') continue;
          const dist = npc.position.distanceTo(car.position);
          if (dist > 30) continue;
          if (dist < 22) sawBreakIn = true;
          if (npc.role === 'civilian') {
            npc.alertState = 'fleeing';
            npc.alertTimer = 14;
            if (dist < 20) this.speakNpc(npc, 'civ_panic_1');
          } else if (npc.role === 'clerk') {
            npc.alertState =
              npc.storeClerkArchetype === 'threaten' ? 'threaten' : 'cowering';
            if (npc.storeClerkArchetype === 'threaten') {
              npc.rig.weaponGroup.visible = true;
            }
          } else {
            npc.alertState = dist < 14 ? 'combat' : 'suspicious';
            npc.lastKnownPlayerPos = car.position.clone();
            npc.alertTimer = 14;
            if (dist < 22) this.speakNpc(npc, 'guard_suspicious');
          }
        }
        if (sawBreakIn) {
          this.wantedLevel = Math.min(3, this.wantedLevel + 1);
        }
      }
    } else if (t < 1.75) {
      // Clutch injured right arm in pain while hunched next to door
      const pulse = Math.sin(t * 14) * 0.06;
      this.assassin.torsoPivot.rotation.x = 0.28 + pulse;
      this.assassin.headPivot.rotation.x = 0.22;
      this.assassin.limbs.rightArm.pivot.rotation.set(-0.92 + pulse, 0, 0.45);
      this.assassin.limbs.leftArm.pivot.rotation.set(-1.32 - pulse, 0, -0.62);
      if (t >= 0.72 && !this.smashPainCried) {
        this.smashPainCried = true;
        this.sound.speak('assassin_window_pain', { force: true });
      }
    } else {
      // Reach in, unlock from inside, and get into driver's seat
      const p = Math.min(1, (t - 1.75) / 0.55);
      this.assassin.torsoPivot.rotation.x = THREE.MathUtils.lerp(0.28, 0.1, p);
      this.assassin.headPivot.rotation.x = THREE.MathUtils.lerp(0.22, 0, p);
      this.assassin.limbs.leftArm.pivot.rotation.set(-0.85 * (1 - p), 0, -0.2);
      this.assassin.limbs.rightArm.pivot.rotation.set(-0.75 * (1 - p), 0, 0.15);

      if (t >= 2.28) {
        car.locked = false;
        car.lockLedMat.color.setHex(0x10b981);
        this.activeCinematic = 'none';
        this.smashCar = null;
        this.assassin.torsoPivot.rotation.set(0, 0, 0);
        this.assassin.headPivot.rotation.set(0, 0, 0);
        this.assassin.limbs.leftArm.pivot.rotation.set(0, 0, 0);
        this.assassin.limbs.rightArm.pivot.rotation.set(0, 0, 0);
        this.camera.fov = 58;
        this.camera.updateProjectionMatrix();
        this.enterVehicle(car);
        return;
      }
    }

    // Tight dramatic over-the-shoulder angle focused on broken window & injured arm
    const fwdX = Math.sin(car.yaw);
    const fwdZ = Math.cos(car.yaw);
    this.camera.fov = 50;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(
      car.position.x + sideX * 3.15 + fwdX * 1.45,
      car.position.y + 1.68,
      car.position.z + sideZ * 3.15 + fwdZ * 1.45,
    );
    this.camera.lookAt(
      this.playerPos.x - sideX * 0.25,
      this.playerPos.y + 1.18,
      this.playerPos.z - sideZ * 0.25,
    );

    updateClothPhysics(
      this.assassin,
      0,
      this.assassin.limbs.leftLeg.pivot.rotation.x,
      this.assassin.limbs.rightLeg.pivot.rotation.x,
      false,
      rawDt,
      0,
      0,
      false,
    );
  }

  private updateHotelCheckinCinematic(rawDt: number) {
    this.cinematicTimer += rawDt;
    const t = this.cinematicTimer;

    const standTarget = _v1.set(-26, 0.14, -74.6);
    const toTarget = _v2.subVectors(standTarget, this.playerPos);
    toTarget.y = 0;
    const dist = toTarget.length();
    if (dist > 0.12) {
      toTarget.normalize();
      this.playerPos.addScaledVector(toTarget, Math.min(dist, 3.2 * rawDt));
      this.walkPhase += rawDt * 8;
    } else {
      this.walkPhase = THREE.MathUtils.damp(this.walkPhase, 0, 8, rawDt);
    }
    this.playerPos.y = this.getGroundHeightAt(this.playerPos.x, this.playerPos.z);

    this.playerYaw = this.dampAngle(this.playerYaw, Math.PI, 8, rawDt);
    this.assassin.root.position.copy(this.playerPos);
    this.assassin.root.rotation.y = this.playerYaw;

    const stride = dist > 0.12 ? Math.sin(this.walkPhase) * 0.42 : 0;
    this.assassin.limbs.leftLeg.pivot.rotation.x = stride;
    this.assassin.limbs.rightLeg.pivot.rotation.x = -stride;
    this.assassin.limbs.leftArm.pivot.rotation.x = -stride * 0.4;
    this.assassin.limbs.rightArm.pivot.rotation.x = stride * 0.4;

    updateClothPhysics(
      this.assassin,
      dist > 0.12 ? 3.0 : 0,
      stride,
      -stride,
      false,
      rawDt,
      0,
      0,
      false,
    );

    const concierge = this.npcs.find((n) => n.id === 'hotel_concierge');
    if (concierge && concierge.alertState !== 'eliminated') {
      concierge.yaw = this.dampAngle(concierge.yaw, 0, 8, rawDt);
      concierge.rig.root.rotation.y = concierge.yaw;
      concierge.rig.rightArm.rotation.x = -0.35 + Math.sin(t * 5) * 0.12;
    }

    if (t >= 1.15 && !this.hotelGreetingSpoken) {
      this.hotelGreetingSpoken = true;
      this.sound.speak('assassin_hotel_reply', { force: true });
    }

    const sweep = Math.min(1, t / 2.4);
    this.camera.fov = 54;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(
      THREE.MathUtils.lerp(-29.2, -22.6, sweep),
      THREE.MathUtils.lerp(2.25, 1.92, sweep),
      THREE.MathUtils.lerp(-71.8, -73.0, sweep),
    );
    this.camera.lookAt(-26, 1.4, -77.6);

    if (t >= 2.45) {
      this.activeCinematic = 'none';
      this.hotelCheckinDone = true;
      this.hotelRoomMenuOpen = true;
      this.camera.fov = 58;
      this.camera.updateProjectionMatrix();
      this.emitSnapshot();
    }
  }

  private startleNearbyBirds(origin: THREE.Vector3, radius: number) {
    let anyStartled = false;
    for (const b of this.birds) {
      if (b.isSkyBird || b.state !== 'perched') continue;
      if (b.position.distanceTo(origin) <= radius) {
        b.state = 'startled';
        b.timer = 4.5 + Math.random() * 3.5;
        b.velocity.set(
          (Math.random() - 0.5) * 6,
          5.2 + Math.random() * 2.5,
          (Math.random() - 0.5) * 6,
        );
        anyStartled = true;
      }
    }
    if (anyStartled) {
      this.sound.playBirdFlutter();
    }
  }

  private updateBirds(dt: number) {
    const startleRange =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.virtualSprint
        ? 6.2
        : 3.6;
    for (const b of this.birds) {
      if (b.isSkyBird) {
        b.orbitAngle += dt * (this.weather === 'rain' ? 0.14 : 0.24);
        b.flapPhase += dt * 7.5;
        const tx = Math.cos(b.orbitAngle) * b.orbitRadius;
        const tz = Math.sin(b.orbitAngle) * b.orbitRadius;
        const ty = (this.weather === 'rain' ? 14 : 20) + Math.sin(b.orbitAngle * 2) * 1.6;
        const nextYaw = Math.atan2(tx - b.position.x, tz - b.position.z);
        b.position.set(tx, ty, tz);
        b.root.position.copy(b.position);
        b.root.rotation.y = nextYaw;
        const flap = Math.sin(b.flapPhase) * 0.55;
        b.leftWingPivot.rotation.z = flap;
        b.rightWingPivot.rotation.z = -flap;
        continue;
      }

      if (b.state === 'perched') {
        if (!this.activeVehicle && b.position.distanceTo(this.playerPos) < startleRange) {
          this.startleNearbyBirds(b.position, 5.5);
        } else {
          // Pecking idle
          b.flapPhase += dt * 2.5;
          b.root.position.set(
            b.perchPos.x,
            b.perchPos.y + Math.max(0, Math.sin(b.flapPhase * 2) * 0.04),
            b.perchPos.z,
          );
          b.root.rotation.x = Math.max(0, Math.sin(b.flapPhase * 1.4)) * 0.35;
          b.leftWingPivot.rotation.z = 0.08;
          b.rightWingPivot.rotation.z = -0.08;
        }
      } else if (b.state === 'startled') {
        b.timer -= dt;
        b.flapPhase += dt * 22;
        b.velocity.y = THREE.MathUtils.damp(b.velocity.y, 1.4, 2.0, dt);
        b.position.addScaledVector(b.velocity, dt);
        b.root.position.copy(b.position);
        b.root.rotation.x = -0.15;
        b.root.rotation.y = Math.atan2(b.velocity.x, b.velocity.z);
        const flap = Math.sin(b.flapPhase) * 0.92;
        b.leftWingPivot.rotation.z = flap;
        b.rightWingPivot.rotation.z = -flap;
        if (b.timer <= 0) {
          b.state = 'gliding';
          b.timer = 4.5;
        }
      } else {
        b.timer -= dt;
        b.flapPhase += dt * 11;
        b.position.lerp(b.perchPos, Math.min(1, dt * 1.1));
        b.root.position.copy(b.position);
        b.root.rotation.x = 0.1;
        b.root.rotation.y = Math.atan2(
          b.perchPos.x - b.position.x,
          b.perchPos.z - b.position.z,
        );
        const flap = Math.sin(b.flapPhase) * 0.45;
        b.leftWingPivot.rotation.z = flap;
        b.rightWingPivot.rotation.z = -flap;
        if (b.position.distanceTo(b.perchPos) < 0.25 || b.timer <= 0) {
          b.position.copy(b.perchPos);
          b.state = 'perched';
        }
      }
    }
  }

  private updateBarWineCinematic(rawDt: number) {
    this.cinematicTimer += rawDt;
    const t = this.cinematicTimer;

    const standTarget = _v1.set(-27.2, 0.14, 28.0);
    this.playerPos.lerp(standTarget, Math.min(1, rawDt * 6));
    this.playerYaw = this.dampAngle(this.playerYaw, -Math.PI * 0.72, 10, rawDt);
    this.assassin.root.position.copy(this.playerPos);
    this.assassin.root.rotation.y = this.playerYaw;
    this.assassin.limbs.leftLeg.pivot.rotation.x = 0;
    this.assassin.limbs.rightLeg.pivot.rotation.x = 0;

    const bartender = this.npcs.find((n) => n.id === 'clerk_lounge');
    if (bartender && bartender.alertState !== 'eliminated') {
      bartender.position.lerp(_v2.set(-28.8, 0.14, 30.8), Math.min(1, rawDt * 4));
      bartender.yaw = this.dampAngle(bartender.yaw, Math.PI * 0.85, 10, rawDt);
      bartender.rig.root.position.copy(bartender.position);
      bartender.rig.root.rotation.y = bartender.yaw;
      bartender.rig.rightArm.rotation.x = -0.85 + Math.sin(t * 7) * 0.22;
    }

    if (t >= 1.1 && !this.wineCinematicServed) {
      this.wineCinematicServed = true;
      this.assassin.handWeapons.wineBottle.visible = true;
      this.sound.playWinePour();
    }
    this.assassin.limbs.rightArm.pivot.rotation.x = t >= 1.1 ? -0.95 : -0.25;

    const p = Math.min(1, t / 2.6);
    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(
      THREE.MathUtils.lerp(-24.2, -25.4, p),
      THREE.MathUtils.lerp(2.1, 1.85, p),
      THREE.MathUtils.lerp(25.2, 26.8, p),
    );
    this.camera.lookAt(-28.0, 1.35, 29.4);

    if (t >= 2.7) {
      this.activeCinematic = 'none';
      this.hasWine = true;
      this.consumableInventory.wine += 1;
      this.equippedConsumable = 'wine';
      this.refreshHandVisual();
      this.camera.fov = 58;
      this.camera.updateProjectionMatrix();
      this.requestPointerLock();
      this.emitSnapshot();
    }
  }

  private updateDeliverWineCinematic(rawDt: number) {
    this.cinematicTimer += rawDt;
    const t = this.cinematicTimer;

    const standTarget = _v1.set(-81.2, 0.14, -81.8);
    this.playerPos.lerp(standTarget, Math.min(1, rawDt * 6));
    this.playerYaw = this.dampAngle(this.playerYaw, Math.PI * 0.88, 10, rawDt);
    this.assassin.root.position.copy(this.playerPos);
    this.assassin.root.rotation.y = this.playerYaw;
    this.assassin.limbs.rightArm.pivot.rotation.x = t < 1.3 ? -0.95 : -0.35;

    const gentleman = this.npcs.find((n) => n.role === 'gentleman' && n.alertState !== 'eliminated');
    if (gentleman) {
      gentleman.yaw = this.dampAngle(gentleman.yaw, 0.25, 10, rawDt);
      gentleman.rig.root.rotation.y = gentleman.yaw;
      gentleman.rig.rightArm.rotation.x = t >= 1.2 ? -1.15 + Math.sin(t * 5) * 0.12 : -0.25;
      gentleman.rig.bodyPivot.rotation.x = t >= 1.2 && t < 2.2 ? 0.18 : 0;
    }

    if (t >= 1.25 && !this.wineDeliveryRewarded) {
      this.wineDeliveryRewarded = true;
      this.consumableInventory.wine = Math.max(0, this.consumableInventory.wine - 1);
      this.hasWine = this.consumableInventory.wine > 0;
      if (this.equippedConsumable === 'wine') this.equippedConsumable = null;
      this.wineDelivered = true;
      this.suitRewardClaimed = true;
      this.cash += 600;
      this.health = this.maxHealth;
      this.kunaiCooldown = 0;
      this.equippedWeapon = 'pistol';
      this.refreshHandVisual();
      this.sound.playWinePour();
      this.sound.playHeistPickup();
      if (gentleman) {
        this.speakNpc(gentleman, 'suit_man_reward');
      } else {
        this.sound.speak('suit_man_reward', { force: true });
      }
      this.spawnBurst(this.villaTablePos.clone().add(new THREE.Vector3(0, 0.9, 0)), 0xfbbf24, 26, 3.6);
    }

    const p = Math.min(1, t / 3.0);
    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(
      THREE.MathUtils.lerp(-78.5, -79.4, p),
      THREE.MathUtils.lerp(2.2, 1.9, p),
      THREE.MathUtils.lerp(-79.0, -83.8, p),
    );
    this.camera.lookAt(-82.0, 1.35, -82.4);

    if (t >= 3.1) {
      this.activeCinematic = 'none';
      if (gentleman) gentleman.rig.bodyPivot.rotation.x = 0;
      this.camera.fov = 58;
      this.camera.updateProjectionMatrix();
      this.requestPointerLock();
      this.emitSnapshot();
    }
  }

  private spawnDynamicStreetNpc(
    id: string,
    name: string,
    role: NpcRole,
    pos: THREE.Vector3,
    yaw: number,
    opts?: {
      fightTargetId?: string | null;
      isPoliceOfficer?: boolean;
      isPlayerFighter?: boolean;
      health?: number;
    },
  ): NpcEntity {
    const rig = createNpcRig(role, this.textures, Math.floor(Math.random() * 12));
    rig.root.position.copy(pos);
    rig.root.rotation.y = yaw;
    this.scene.add(rig.root);

    const npc: NpcEntity = {
      id,
      name,
      role,
      voiceName: role === 'police' ? 'Charon' : 'Puck',
      isIndoorStore: false,
      isBoutiqueResident: false,
      isPosterWorker: false,
      rig,
      position: pos.clone(),
      yaw,
      health: opts?.health ?? (role === 'police' ? 110 : 65),
      maxHealth: opts?.health ?? (role === 'police' ? 110 : 65),
      alertState: opts?.fightTargetId ? 'fighting' : 'patrol',
      alertTimer: 16,
      attackCooldown: 0.9,
      muzzleTimer: 0,
      waypoints: [pos.clone()],
      waypointIndex: 0,
      lastKnownPlayerPos: null,
      speechCooldown: 2,
      walkPhase: 0,
      deathTimer: 0,
      ragdollSeed: Math.random() > 0.5 ? 1 : -1,
      ragdollFallDir: -1,
      ragdollVel: new THREE.Vector3(),
      suspicion: 0,
      callTimer: 0,
      targetPosterId: null,
      posterHangTimer: 0,
      fightTargetId: opts?.fightTargetId ?? null,
      fightTimer: 0,
      punchCooldown: 0.4 + Math.random() * 0.4,
      isDynamicSpawn: true,
      isPoliceOfficer: Boolean(opts?.isPoliceOfficer),
      isPlayerFighter: Boolean(opts?.isPlayerFighter),
      disposed: false,
    };
    this.npcs.push(npc);
    return npc;
  }

  private triggerCarBrawl(
    carA: DriveableVehicleSpec,
    carB: DriveableVehicleSpec | null,
    vsPlayer: boolean,
  ) {
    carA.crashCooldown = 14;
    carA.isNpcTraffic = false;
    carA.speed = 0;
    carA.driverModel.visible = false;
    this.damageVehicleAt(carA, 7.5, 'front');

    const exitAx = carA.position.x + Math.cos(carA.yaw) * 1.65;
    const exitAz = carA.position.z - Math.sin(carA.yaw) * 1.65;
    const posA = new THREE.Vector3(exitAx, this.getGroundHeightAt(exitAx, exitAz), exitAz);
    const stamp = Math.floor(performance.now());
    const idA = `brawler_a_${stamp}`;

    if (!vsPlayer && carB) {
      carB.crashCooldown = 14;
      carB.isNpcTraffic = false;
      carB.speed = 0;
      carB.driverModel.visible = false;
      this.damageVehicleAt(carB, 7.5, 'front');

      const exitBx = carB.position.x + Math.cos(carB.yaw) * 1.65;
      const exitBz = carB.position.z - Math.sin(carB.yaw) * 1.65;
      const posB = new THREE.Vector3(exitBx, this.getGroundHeightAt(exitBx, exitBz), exitBz);
      const idB = `brawler_b_${stamp}`;

      const yawA = Math.atan2(posB.x - posA.x, posB.z - posA.z);
      const yawB = Math.atan2(posA.x - posB.x, posA.z - posB.z);
      const npcA = this.spawnDynamicStreetNpc(idA, 'Motorist A', 'civilian', posA, yawA, {
        fightTargetId: idB,
      });
      const npcB = this.spawnDynamicStreetNpc(idB, 'Motorist B', 'civilian', posB, yawB, {
        fightTargetId: idA,
      });
      this.sound.playCensorBleep();
      this.speakNpc(npcA, 'driver_fight_1');
      this.speakNpc(npcB, 'driver_fight_2');
    } else {
      // Player vehicle collision: angry driver exits to fight (plus passenger/nearby driver if another car is close!)
      const yawA = Math.atan2(this.playerPos.x - posA.x, this.playerPos.z - posA.z);
      const nearbyOtherNpc = this.npcs.find(
        (n) =>
          n.alertState !== 'eliminated' &&
          !n.isPoliceOfficer &&
          (n.role === 'civilian' || n.role === 'guard') &&
          n.position.distanceTo(posA) < 12,
      );
      if (nearbyOtherNpc && Math.random() < 0.45) {
        const npcA = this.spawnDynamicStreetNpc(idA, 'Furious Driver', 'civilian', posA, yawA, {
          fightTargetId: nearbyOtherNpc.id,
        });
        nearbyOtherNpc.alertState = 'fighting';
        nearbyOtherNpc.fightTargetId = idA;
        nearbyOtherNpc.punchCooldown = 0.6;
        this.sound.playCensorBleep();
        this.speakNpc(npcA, 'driver_fight_1');
      } else {
        const npcA = this.spawnDynamicStreetNpc(idA, 'Furious Driver', 'civilian', posA, yawA, {
          fightTargetId: 'player',
          isPlayerFighter: true,
        });
        this.sound.playCensorBleep();
        this.speakNpc(npcA, 'driver_fight_1');
      }
    }
  }

  private updateTrafficVehicles(dt: number) {
    const swerveLines = ['driver_swerve_1', 'driver_swerve_2'];

    for (const car of this.vehicles) {
      if (car === this.activeVehicle || !car.isNpcTraffic) continue;
      if (car.trafficWaypoints.length === 0) continue;

      car.hornCooldown = Math.max(0, car.hornCooldown - dt);
      car.crashCooldown = Math.max(0, car.crashCooldown - dt);
      car.swerveTimer = Math.max(0, car.swerveTimer - dt);

      const wp = car.trafficWaypoints[car.trafficWpIndex];
      const toWpX = wp.x - car.position.x;
      const toWpZ = wp.z - car.position.z;
      const distToWp = Math.hypot(toWpX, toWpZ);
      if (distToWp < 2.6) {
        car.trafficWpIndex =
          (car.trafficWpIndex + 1) % car.trafficWaypoints.length;
      } else if (distToWp > 0.1 && car.swerveTimer <= 0) {
        const desiredYaw = Math.atan2(toWpX, toWpZ);
        car.yaw = this.dampAngle(car.yaw, desiredYaw, 4.2, dt);
      }

      if (car.swerveTimer > 0) {
        car.yaw += car.swerveDir * 1.45 * dt;
      }

      const fwdX = Math.sin(car.yaw);
      const fwdZ = Math.cos(car.yaw);
      const rightX = Math.cos(car.yaw);
      const rightZ = -Math.sin(car.yaw);

      let blockedByPlayer = false;
      if (!this.activeVehicle && !this.isRagdoll) {
        const dx = this.playerPos.x - car.position.x;
        const dz = this.playerPos.z - car.position.z;
        const fwdDist = dx * fwdX + dz * fwdZ;
        const latDist = dx * rightX + dz * rightZ;

        if (fwdDist > 1.5 && fwdDist < 8.8 && Math.abs(latDist) < 2.05) {
          blockedByPlayer = true;
          if (car.hornCooldown <= 0) {
            car.hornCooldown = 2.8;
            this.sound.playCarHorn();
            this.sound.playCensorBleep();
            const camRightX = Math.cos(this.camYaw);
            const camRightZ = -Math.sin(this.camYaw);
            const dist = Math.hypot(dx, dz);
            const pan =
              dist > 0.05
                ? THREE.MathUtils.clamp(
                    ((-dx * camRightX - dz * camRightZ) / dist),
                    -0.88,
                    0.88,
                  )
                : 0;
            const curseLines = ['driver_curse_1', 'driver_curse_2', 'driver_curse_3'];
            const line =
              curseLines[Math.floor(Math.random() * curseLines.length)];
            this.sound.speak(line, { npcId: car.id, distance: dist, pan });
          }
        } else if (
          fwdDist > -1.9 &&
          fwdDist < 2.15 &&
          Math.abs(latDist) < 1.05 &&
          Math.abs(car.speed) > 4.2
        ) {
          const hitSpeed = Math.abs(car.speed);
          const sign = Math.sign(car.speed) || 1;
          const hitVel = new THREE.Vector3(
            Math.sin(car.yaw) * sign * Math.max(5.5, hitSpeed * 0.9),
            hitSpeed > 7 ? 3.2 : 1.6,
            Math.cos(car.yaw) * sign * Math.max(5.5, hitSpeed * 0.9),
          );
          car.speed = 0;
          this.onPlayerHit(10, hitVel, 0.72);
          if (this.realismMode === 'new' && this.health > 0 && !this.isRagdoll) {
            this.triggerPlayerEuphoriaKnockdown(hitVel, 0.72);
          }
        }
      }

      // Check near-collision with other vehicles (including Player's activeVehicle!)
      let blockedByVehicleOrNpc = false;
      for (const other of this.vehicles) {
        if (other === car) continue;
        const dx = other.position.x - car.position.x;
        const dz = other.position.z - car.position.z;
        const dist = Math.hypot(dx, dz);
        const fwdDist = dx * fwdX + dz * fwdZ;
        const latDist = dx * rightX + dz * rightZ;

        const isActiveClose = other === this.activeVehicle || other.isNpcTraffic;
        if (
          isActiveClose &&
          car.crashCooldown <= 0 &&
          fwdDist > 2.2 &&
          fwdDist < 10.5 &&
          Math.abs(latDist) < 2.65
        ) {
          if (car.hornCooldown <= 0) {
            car.hornCooldown = 3.0;
            this.sound.playCarHorn();
            this.sound.playCensorBleep();
            const playerD = car.position.distanceTo(this.playerPos);
            if (playerD < 46) {
              const line = swerveLines[Math.floor(Math.random() * swerveLines.length)];
              this.sound.speak(line, { npcId: car.id, distance: playerD, pan: 0 });
            }
          }
          if (car.swerveTimer <= 0 && fwdDist > 4.8 && Math.random() < 0.55) {
            car.swerveTimer = 0.85;
            car.swerveDir = latDist >= 0 ? -1 : 1;
          } else if (dist < 4.5 && other.isNpcTraffic) {
            this.triggerCarBrawl(car, other, false);
            break;
          }
        }

        if (fwdDist > 0 && fwdDist < 6.4 && Math.abs(latDist) < 2.1 && car.swerveTimer <= 0) {
          blockedByVehicleOrNpc = true;
          break;
        }
      }

      if (!car.isNpcTraffic) continue; // may have stopped for brawl

      if (!blockedByVehicleOrNpc) {
        for (const npc of this.npcs) {
          if (npc.alertState === 'eliminated' || npc.disposed) continue;
          const dx = npc.position.x - car.position.x;
          const dz = npc.position.z - car.position.z;
          const fwdDist = dx * fwdX + dz * fwdZ;
          const latDist = dx * rightX + dz * rightZ;
          if (fwdDist > 1.4 && fwdDist < 5.4 && Math.abs(latDist) < 1.45) {
            blockedByVehicleOrNpc = true;
            break;
          }
        }
      }

      const targetSpeed =
        blockedByPlayer || blockedByVehicleOrNpc ? 0 : car.swerveTimer > 0 ? 10.8 : 9.4;
      car.speed = THREE.MathUtils.damp(
        car.speed,
        targetSpeed,
        targetSpeed === 0 ? 10 : 3.2,
        dt,
      );

      car.position.x += fwdX * car.speed * dt;
      car.position.z += fwdZ * car.speed * dt;
      for (const w of car.wheels) {
        w.rotation.x += (car.speed * dt) / 0.34;
      }

      car.root.position.copy(car.position);
      car.root.rotation.y = car.yaw;

      const halfX =
        Math.abs(Math.cos(car.yaw)) * 1.05 + Math.abs(Math.sin(car.yaw)) * 2.15;
      const halfZ =
        Math.abs(Math.sin(car.yaw)) * 1.05 + Math.abs(Math.cos(car.yaw)) * 2.15;
      const col = this.colliders[car.colliderIndex];
      if (col) {
        col.minX = car.position.x - halfX;
        col.maxX = car.position.x + halfX;
        col.minZ = car.position.z - halfZ;
        col.maxZ = car.position.z + halfZ;
        col.height = 1.58;
      }
    }
  }

  private updateVehicleDriving(dt: number) {
    const car = this.activeVehicle;
    if (!car) return;

    this.rolloverScrapeCooldown = Math.max(0, this.rolloverScrapeCooldown - dt);

    const kbThrottle =
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const throttle = THREE.MathUtils.clamp(
      kbThrottle + this.virtualThrottle,
      -1,
      1,
    );
    const kbSteer =
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) -
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0);
    const steerInput = THREE.MathUtils.clamp(kbSteer + this.virtualSteer, -1, 1);
    const handbrake = this.keys.has('Space') || this.virtualHandbrake;

    // NEW MODE ONLY: Hard-braking while turning sharply at speed triggers dramatic multi-angle car rollover!
    if (this.realismMode === 'new' && !car.exploded) {
      const hardBraking = (throttle < -0.35 && car.speed > 4) || handbrake;
      const sharpTurning = Math.abs(steerInput) >= 0.65;
      if (car.speed >= 13.5 && hardBraking && sharpTurning) {
        this.rolloverBrakeTurnHold += dt;
        if (this.rolloverBrakeTurnHold >= 0.08) {
          this.rolloverBrakeTurnHold = 0;
          this.startCarRolloverCinematic(car, Math.sign(steerInput) || 1);
          return;
        }
      } else {
        this.rolloverBrakeTurnHold = Math.max(0, this.rolloverBrakeTurnHold - dt * 2.5);
      }
    }

    if (throttle > 0) {
      car.speed = Math.min(car.maxSpeed, car.speed + car.accel * throttle * dt);
    } else if (throttle < 0) {
      car.speed = Math.max(-12, car.speed + (car.accel + 2) * throttle * dt);
    } else {
      car.speed = THREE.MathUtils.damp(car.speed, 0, handbrake ? 6 : 1.6, dt);
    }

    if (handbrake) {
      car.speed = THREE.MathUtils.damp(car.speed, 0, 7.5, dt);
    }

    const steerRate =
      Math.abs(car.speed) > 0.5
        ? 2.15 * Math.sign(car.speed) * Math.min(1, Math.abs(car.speed) / 6)
        : 0;
    car.yaw += steerInput * steerRate * dt;

    // Smooth camera follow behind car
    if (!this.pointerLocked && !this.isMouseDragging && !this.isTouchLooking) {
      this.camYaw = this.dampAngle(this.camYaw, car.yaw + Math.PI, 3.2, dt);
    }

    const fwdX = Math.sin(car.yaw);
    const fwdZ = Math.cos(car.yaw);
    car.position.x += fwdX * car.speed * dt;
    car.position.z += fwdZ * car.speed * dt;

    // Spin wheels
    for (const w of car.wheels) {
      w.rotation.x += (car.speed * dt) / 0.34;
    }

    const impactSpeed = Math.abs(car.speed);

    // Near-collision / actual bump against NPC traffic cars -> swerve & curse OR driver gets out to fight!
    if (impactSpeed > 3.2) {
      for (const other of this.vehicles) {
        if (other === car || !other.isNpcTraffic || other.crashCooldown > 0) continue;
        const dist = car.position.distanceTo(other.position);
        if (dist < 4.2) {
          this.triggerCarBrawl(other, car, true);
          car.speed *= 0.25;
          break;
        }
      }
    }

    // 1. Smash through storefront glass!
    for (const glass of this.destructibleGlass) {
      if (glass.shattered) continue;
      if (
        car.position.x > glass.minX - 1.5 &&
        car.position.x < glass.maxX + 1.5 &&
        car.position.z > glass.minZ - 1.5 &&
        car.position.z < glass.maxZ + 1.5
      ) {
        this.shatterGlassPane(glass);
        car.speed *= 0.85;
      }
    }

    // 2. Snap Utility Poles on high-speed impact!
    for (const pole of this.utilityPoles) {
      if (pole.fallen) continue;
      const dx = car.position.x - pole.x;
      const dz = car.position.z - pole.z;
      if (dx * dx + dz * dz < 1.9 * 1.9 && impactSpeed > 6.5) {
        pole.fallen = true;
        pole.fallYaw = car.yaw;
        const col = this.colliders[pole.colliderIndex];
        if (col) col.height = -1;
        pole.wires.forEach((w) => {
          w.visible = false;
        });
        this.spawnBurst(new THREE.Vector3(pole.x, 4.5, pole.z), 0x38bdf8, 20, 5.0);
        this.damageVehicleAt(car, impactSpeed * 0.7, 'front');
        if (car.exploded) return;
        car.speed *= 0.72;
      }
    }

    // 3. Hit NPCs with car (plus real-time Euphoria momentum transfer to fallen bodies in New mode!)
    if (impactSpeed > 4.5) {
      const carSign = car.speed >= 0 ? 1 : -1;
      for (const npc of this.npcs) {
        if (npc.disposed) continue;
        const d = npc.position.distanceTo(car.position);
        if (d < 2.25) {
          _v3.subVectors(npc.position, car.position).setY(0);
          if (_v3.lengthSq() < 0.001) {
            _v3.set(fwdX * carSign, 0, fwdZ * carSign);
          } else {
            _v3.normalize();
          }
          if (npc.alertState === 'eliminated' || (this.realismMode === 'new' && npc.euphoria)) {
            if (this.realismMode === 'new' && npc.euphoria) {
              const pushOut = 2.28 - d;
              if (pushOut > 0) {
                npc.position.addScaledVector(_v3, pushOut);
              }
              const bumperVel = new THREE.Vector3(
                (_v3.x * 0.5 + fwdX * carSign * 0.5) * Math.min(14, impactSpeed * 0.85),
                Math.min(4.8, impactSpeed * 0.28),
                (_v3.z * 0.5 + fwdZ * carSign * 0.5) * Math.min(14, impactSpeed * 0.85),
              );
              applyEuphoriaImpulse(npc.euphoria, bumperVel, 0.42, npc.yaw);
            }
            continue;
          }
          const bumpDmg =
            this.realismMode === 'new' && impactSpeed < 9.5
              ? impactSpeed * 4.5
              : impactSpeed * 9;
          this.damageNpc(npc, bumpDmg, false, _v3, 'blunt', 'torso', impactSpeed);
        }
      }
    }

    // 4. Solid building / barrier / parked car collision -> New mode wall sparks, scratches, panel drops & ejection vs Classic mode
    if (this.realismMode === 'new') {
      // Side-wall proximity & scrape check (left = +X local, right = -X local)
      const cosY = Math.cos(car.yaw);
      const sinY = Math.sin(car.yaw);
      let leftWallHit = false;
      let rightWallHit = false;
      let leftContactPt: THREE.Vector3 | null = null;
      let rightContactPt: THREE.Vector3 | null = null;

      if (impactSpeed > 1.6) {
        const halfW = car.variant === 'garbage_truck' ? 1.15 : 1.02;
        const sampleZ = [-1.05, 0.05, 1.12];
        for (const sideSign of [1, -1] as const) {
          const lx = sideSign * halfW;
          for (const lz of sampleZ) {
            const wx = car.position.x + lx * cosY + lz * sinY;
            const wz = car.position.z - lx * sinY + lz * cosY;
            for (let ci = 0; ci < this.colliders.length; ci++) {
              if (ci === car.colliderIndex) continue;
              const c = this.colliders[ci];
              const minY = c.minY ?? 0;
              if (c.height < 1.2) continue;
              if (car.position.y + 1.5 < minY || car.position.y >= c.height - 0.15) continue;
              const cx = THREE.MathUtils.clamp(wx, c.minX, c.maxX);
              const cz = THREE.MathUtils.clamp(wz, c.minZ, c.maxZ);
              const dx = wx - cx;
              const dz = wz - cz;
              if (dx * dx + dz * dz < 0.24 * 0.24) {
                if (sideSign > 0) {
                  leftWallHit = true;
                  leftContactPt = new THREE.Vector3(cx, car.position.y + 0.78, cz);
                } else {
                  rightWallHit = true;
                  rightContactPt = new THREE.Vector3(cx, car.position.y + 0.78, cz);
                }
                break;
              }
            }
            if ((sideSign > 0 && leftWallHit) || (sideSign < 0 && rightWallHit)) break;
          }
        }
      }

      const colRes = this.resolveCircleCollisionsWithNormal(car.position, 1.45);
      const hasNormal = Math.abs(colRes.nx) > 0.001 || Math.abs(colRes.nz) > 0.001;
      const leftDot = cosY * colRes.nx - sinY * colRes.nz;

      if (colRes.pen > 0.008 && hasNormal && impactSpeed > 1.6) {
        if (leftDot < -0.22) {
          leftWallHit = true;
          if (!leftContactPt) {
            leftContactPt = new THREE.Vector3(
              car.position.x + cosY * 1.0,
              car.position.y + 0.78,
              car.position.z - sinY * 1.0,
            );
          }
        } else if (leftDot > 0.22) {
          rightWallHit = true;
          if (!rightContactPt) {
            rightContactPt = new THREE.Vector3(
              car.position.x - cosY * 1.0,
              car.position.y + 0.78,
              car.position.z + sinY * 1.0,
            );
          }
        }
      }

      if ((leftWallHit || rightWallHit) && impactSpeed > 1.8) {
        car.speed *= Math.exp(-1.35 * dt);
        if (this.rolloverScrapeCooldown <= 0) {
          this.rolloverScrapeCooldown = 0.1;
          this.sound.playCarScrapeSparks();
        }
        if (leftWallHit && leftContactPt) {
          car.leftScratchDecal.visible = true;
          car.wallScrapeTimerLeft += dt;
          this.spawnBurst(
            leftContactPt,
            Math.random() < 0.6 ? 0xfbbf24 : 0xf97316,
            8,
            4.2,
          );
          if (car.wallScrapeTimerLeft >= 0.28 && !car.leftPanelDetached && car.leftPanel.parent) {
            car.leftPanelDetached = true;
            this.detachCarPart(car, car.leftPanel, 1.15);
            this.sound.playMetalCrash(0.62);
          }
          if (car.wallScrapeTimerLeft >= 0.68 && !car.leftDoorDetached && car.leftDoor.parent) {
            car.leftDoorDetached = true;
            this.detachCarPart(car, car.leftDoor, 1.2);
            this.sound.playMetalCrash(0.75);
          }
        }
        if (rightWallHit && rightContactPt) {
          car.rightScratchDecal.visible = true;
          car.wallScrapeTimerRight += dt;
          this.spawnBurst(
            rightContactPt,
            Math.random() < 0.6 ? 0xfbbf24 : 0xf97316,
            8,
            4.2,
          );
          if (car.wallScrapeTimerRight >= 0.28 && !car.rightPanelDetached && car.rightPanel.parent) {
            car.rightPanelDetached = true;
            this.detachCarPart(car, car.rightPanel, 1.15);
            this.sound.playMetalCrash(0.62);
          }
          if (car.wallScrapeTimerRight >= 0.68 && !car.rightDoorDetached && car.rightDoor.parent) {
            car.rightDoorDetached = true;
            this.detachCarPart(car, car.rightDoor, 1.2);
            this.sound.playMetalCrash(0.75);
          }
        }
      }

      if (colRes.pen > 0.03) {
        const velDotN = hasNormal
          ? (fwdX * colRes.nx + fwdZ * colRes.nz) * car.speed
          : -impactSpeed;
        const wallHitSpeed = Math.max(0, -velDotN);
        if (wallHitSpeed > 5.5) {
          const hitSpot: 'front' | 'rear' | 'side' =
            car.speed < 0 ? 'rear' : Math.abs(leftDot) > 0.65 ? 'side' : 'front';
          this.damageVehicleAt(car, wallHitSpeed, hitSpot);
          if (car.exploded) return;

          // High-speed frontal crash -> eject player through windshield with blood effect & wall muscle response!
          if (car.speed > 0 && wallHitSpeed >= 15.5) {
            if (!car.windshieldBroken) {
              car.windshieldBroken = true;
              car.windshield.visible = false;
              car.windshieldCrackOverlay.visible = false;
              this.sound.playGlassShatter();
            }
            const wsPt = new THREE.Vector3(
              car.position.x + fwdX * 1.15,
              car.position.y + 1.18,
              car.position.z + fwdZ * 1.15,
            );
            this.spawnBurst(wsPt, 0x991b1b, 30, 5.2);
            this.spawnBurst(wsPt, 0xbae6fd, 24, 5.6);
            this.sound.playBodySplatGore();

            car.speed *= -0.14;
            car.root.position.copy(car.position);
            car.root.rotation.y = car.yaw;
            this.activeVehicle = null;

            const groundEject = this.getGroundHeightAt(car.position.x, car.position.z, car.position.y);
            this.playerPos.set(
              car.position.x + fwdX * 1.48,
              groundEject + 0.32,
              car.position.z + fwdZ * 1.48,
            );
            this.playerYaw = car.yaw;
            this.assassin.root.visible = true;
            this.assassin.root.position.copy(this.playerPos);
            this.assassin.root.rotation.set(0, this.playerYaw, 0);
            setAssassinCrashInjuries(this.assassin, true);

            const ejectSpd = Math.min(26, wallHitSpeed * 0.96);
            const ejectVel = new THREE.Vector3(fwdX * ejectSpd, 4.4, fwdZ * ejectSpd);
            const fatalCrash = wallHitSpeed >= 21.5 || this.health <= wallHitSpeed * 1.6;
            this.onPlayerHit(fatalCrash ? 200 : Math.round(wallHitSpeed * 1.8), ejectVel, 1.15);

            if (!this.isRagdoll && this.health > 0) {
              this.playerKnockdownRagdoll = true;
              this.pendingWastedAfterEjection = false;
              this.ejectedFlightTimer = 0;
              this.playerEuphoria = createEuphoriaState({
                worldVel: ejectVel,
                impactSpeed: ejectSpd,
                hitHeight: 1.15,
                characterYaw: this.playerYaw,
                recoverIfAlive: true,
                startAirborne: true,
              });
            }
            return;
          } else if (wallHitSpeed >= 13.5) {
            this.onPlayerHit(Math.round(wallHitSpeed * 1.6));
          }
          car.speed *= -0.22;
        }
      }

      // Low-health smoke / ember warning & potential sudden explosion during driving
      if (car.health <= 42 && !car.exploded) {
        car.smokeTimer += dt;
        if (car.smokeTimer >= 0.16) {
          car.smokeTimer = 0;
          const hoodPos = new THREE.Vector3(
            car.position.x + fwdX * 1.35,
            car.position.y + 1.02,
            car.position.z + fwdZ * 1.35,
          );
          this.spawnBurst(hoodPos, car.health < 20 ? 0xf97316 : 0x3f3f46, 5, 2.2);
          if (car.health < 16 && impactSpeed > 11 && Math.random() < 0.09) {
            this.triggerCarExplosion(car, true);
            return;
          }
        }
      }
    } else {
      // Classic Old mode: preserve exact original crash behavior
      const pen = this.resolveCircleCollisions(car.position, 1.45);
      if (pen > 0.04 && impactSpeed > 5.5) {
        this.damageVehicleAt(car, impactSpeed, car.speed < 0 ? 'rear' : 'front');
        if (impactSpeed >= 21.5) {
          car.speed = 0;
          this.triggerWasted('crash');
          return;
        } else if (impactSpeed >= 13.5) {
          this.onPlayerHit(Math.round(impactSpeed * 1.8));
        }
        car.speed *= -0.22;
      }
    }

    const carGroundY = this.getGroundHeightAt(car.position.x, car.position.z, car.position.y);
    car.position.y = Math.max(-20, carGroundY);
    if (this.fallDeathY !== null && car.position.y < this.fallDeathY) {
      this.activeVehicle = null;
      this.assassin.root.visible = true;
      this.playerPos.copy(car.position);
      this.triggerHighFallCinematic(-115, 0, 0, false);
      return;
    }

    car.root.position.copy(car.position);
    car.root.rotation.y = car.yaw;
    this.playerPos.copy(car.position);
  }

  private startCarRolloverCinematic(
    car: DriveableVehicleSpec,
    steerSign: number,
  ) {
    this.activeCinematic = 'car_rollover';
    this.cinematicTimer = 0;
    this.rolloverCar = car;
    this.rolloverDir = steerSign;
    this.rolloverForwardYaw = car.yaw;
    this.rolloverStartPos.copy(car.position);
    this.rolloverWillExplode = Math.random() < (car.health < 45 ? 0.5 : 0.28);
    this.rolloverExploded = false;
    this.rolloverGlassShattered = false;
    this.rolloverGlassBlown = false;
    this.rolloverDoorsOff = false;
    this.rolloverHoodOff = false;
    this.rolloverTrunkOff = false;
    this.rolloverRoofOff = false;
    this.rolloverFixedCamLocked = false;
    this.rolloverInjuriesShown = false;
    this.rolloverScrapeCooldown = 0;
    this.keys.clear();
    this.weaponWheelOpen = false;
    this.sound.playMetalCrash(0.95);
    this.emitSnapshot();
  }

  private updateCarRolloverCinematic(rawDt: number) {
    this.cinematicTimer += rawDt;
    this.rolloverScrapeCooldown = Math.max(0, this.rolloverScrapeCooldown - rawDt);
    const t = this.cinematicTimer;
    const car = this.rolloverCar;
    if (!car) {
      this.activeCinematic = 'none';
      return;
    }

    const fwdX = Math.sin(this.rolloverForwardYaw);
    const fwdZ = Math.cos(this.rolloverForwardYaw);
    const rightX = Math.cos(this.rolloverForwardYaw);
    const rightZ = -Math.sin(this.rolloverForwardYaw);

    if (t < 2.55) {
      // Phase 1: Multi-angle violent barrel roll with parts & glass flying off (and occasional explosion!)
      const p = THREE.MathUtils.clamp(t / 2.55, 0, 1);
      const slideDist = p * 22.0 * (1 - 0.18 * p);
      car.position.x = this.rolloverStartPos.x + fwdX * slideDist + rightX * Math.sin(p * Math.PI) * this.rolloverDir * 1.4;
      car.position.z = this.rolloverStartPos.z + fwdZ * slideDist + rightZ * Math.sin(p * Math.PI) * this.rolloverDir * 1.4;
      this.resolveCircleCollisions(car.position, 1.45);
      const groundY = this.getGroundHeightAt(car.position.x, car.position.z, car.position.y);
      const bounceY = Math.abs(Math.sin(p * Math.PI * 3)) * 1.25 * (1 - p * 0.55);
      // Settle inverted on roof frame (roll = +/-PI -> chassis bottom faces sky, offset +0.62 so roof rests on road)
      const settleLift = THREE.MathUtils.smoothstep(p, 0.72, 1.0) * 0.65;
      car.position.y = groundY + bounceY + settleLift;

      const rollAngle = p * Math.PI * 3 * this.rolloverDir;
      car.root.position.copy(car.position);
      car.root.rotation.order = 'YXZ';
      car.root.rotation.set(
        Math.sin(p * Math.PI * 4) * 0.18,
        this.rolloverForwardYaw + p * 0.52 * this.rolloverDir,
        rollAngle,
      );

      if (t >= 0.24 && !this.rolloverGlassShattered) {
        this.rolloverGlassShattered = true;
        car.leftScratchDecal.visible = true;
        car.rightScratchDecal.visible = true;
        if (!car.windshieldBroken) {
          car.windshieldCracked = true;
          car.windshieldCrackOverlay.visible = true;
        }
        if (!car.sideWindowsBroken) {
          car.sideWindowsCracked = true;
          car.sideWinCrackOverlay.visible = true;
        }
        this.sound.playGlassShatter();
        this.spawnBurst(car.position.clone().add(new THREE.Vector3(0, 1.1, 0)), 0xe0f2fe, 18, 4.2);
      }

      if (t >= 0.52 && !this.rolloverDoorsOff) {
        this.rolloverDoorsOff = true;
        this.sound.playMetalCrash(1.05);
        if (!car.leftPanelDetached && car.leftPanel.parent) {
          car.leftPanelDetached = true;
          this.detachCarPart(car, car.leftPanel, 1.5);
        }
        if (!car.rightPanelDetached && car.rightPanel.parent) {
          car.rightPanelDetached = true;
          this.detachCarPart(car, car.rightPanel, 1.5);
        }
        if (!car.leftDoorDetached && car.leftDoor.parent) {
          car.leftDoorDetached = true;
          this.detachCarPart(car, car.leftDoor, 1.65);
        }
        if (!car.rightDoorDetached && car.rightDoor.parent) {
          car.rightDoorDetached = true;
          this.detachCarPart(car, car.rightDoor, 1.65);
        }
        this.spawnBurst(car.position.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xfbbf24, 34, 6.2);
      }

      if (t >= 0.92 && !this.rolloverHoodOff) {
        this.rolloverHoodOff = true;
        this.sound.playMetalCrash(1.0);
        if (!car.hoodDetached && car.hood.parent) {
          car.hoodDetached = true;
          this.detachCarPart(car, car.hood, 1.7);
        }
        if (!this.rolloverGlassBlown) {
          this.rolloverGlassBlown = true;
          car.windshieldBroken = true;
          car.windshield.visible = false;
          car.windshieldCrackOverlay.visible = false;
          car.sideWindowsBroken = true;
          car.sideWindows.visible = false;
          car.sideWinCrackOverlay.visible = false;
          this.sound.playGlassShatter();
          this.spawnBurst(car.position.clone().add(new THREE.Vector3(0, 1.1, 0)), 0xbae6fd, 28, 5.5);
        }
      }

      if (t >= 1.38 && !this.rolloverTrunkOff) {
        this.rolloverTrunkOff = true;
        if (!car.trunkDetached && car.trunkLid.parent) {
          car.trunkDetached = true;
          this.detachCarPart(car, car.trunkLid, 1.65);
        }
        this.sound.playMetalCrash(0.95);
        this.spawnBurst(car.position.clone().add(new THREE.Vector3(0, 0.6, 0)), 0xf97316, 26, 5.4);
      }

      if (t >= 1.82 && !this.rolloverRoofOff) {
        this.rolloverRoofOff = true;
        if (!car.roofDetached && car.roof.parent) {
          car.roofDetached = true;
          this.detachCarPart(car, car.roof, 1.75);
        }
        this.sound.playMetalCrash(1.1);
        this.spawnBurst(car.position.clone().add(new THREE.Vector3(0, 0.9, 0)), 0xfbbf24, 32, 6.0);
      }

      // Continuous sparks when rolling body touches pavement
      if (bounceY < 0.28 && this.rolloverScrapeCooldown <= 0) {
        this.rolloverScrapeCooldown = 0.08;
        this.sound.playCarScrapeSparks();
        this.spawnBurst(new THREE.Vector3(car.position.x, groundY + 0.15, car.position.z), 0xfbbf24, 12, 4.8);
      }

      // Mid-roll optional explosion!
      if (this.rolloverWillExplode && !this.rolloverExploded && t >= 1.55) {
        this.rolloverExploded = true;
        this.rolloverCar = null;
        car.root.rotation.order = 'YXZ';
        car.root.rotation.set(0, this.rolloverForwardYaw, rollAngle);
        this.triggerCarExplosion(car, true);
        return;
      }

      // Multi-angle camera cuts across rollover
      this.camera.fov = 64;
      this.camera.updateProjectionMatrix();
      if (t < 0.85) {
        // Angle 1: Low front-quarter wheel-level shot catching first flip
        this.camera.position.set(
          car.position.x + fwdX * 5.2 + rightX * 3.4 * this.rolloverDir,
          groundY + 0.95,
          car.position.z + fwdZ * 5.2 + rightZ * 3.4 * this.rolloverDir,
        );
      } else if (t < 1.7) {
        // Angle 2: Side-chase tracking shot showing doors, hood & trunk tearing free
        this.camera.position.set(
          car.position.x - rightX * 6.4 * this.rolloverDir,
          groundY + 2.35,
          car.position.z - rightZ * 6.4 * this.rolloverDir,
        );
      } else {
        // Angle 3: Low rear-quarter impact shot watching roof fly off
        this.camera.position.set(
          car.position.x - fwdX * 6.2 + rightX * 2.8 * this.rolloverDir,
          groundY + 1.35,
          car.position.z - fwdZ * 6.2 + rightZ * 2.8 * this.rolloverDir,
        );
      }
      this.camera.lookAt(car.position.x, car.position.y + 0.55, car.position.z);
    } else if (t < 4.35) {
      // Phase 2: Camera LOCKS into fixed position while overturned car slides toward screen trailing metal sparks!
      if (!this.rolloverFixedCamLocked) {
        this.rolloverFixedCamLocked = true;
        this.rolloverSlideStartPos.copy(car.position);
        const camGround = this.getGroundHeightAt(
          car.position.x + fwdX * 13.5,
          car.position.z + fwdZ * 13.5,
          car.position.y,
        );
        this.rolloverFixedCamPos.set(
          car.position.x + fwdX * 13.5 + rightX * 1.15,
          camGround + 0.78,
          car.position.z + fwdZ * 13.5 + rightZ * 1.15,
        );
      }

      const sp = THREE.MathUtils.clamp((t - 2.55) / 1.8, 0, 1);
      const easeOut = 1 - Math.pow(1 - sp, 2.2);
      const slideForward = easeOut * 10.2;
      car.position.x = this.rolloverSlideStartPos.x + fwdX * slideForward;
      car.position.z = this.rolloverSlideStartPos.z + fwdZ * slideForward;
      this.resolveCircleCollisions(car.position, 1.45);
      const groundY = this.getGroundHeightAt(car.position.x, car.position.z, car.position.y);
      car.position.y = groundY + 0.68;

      car.root.position.copy(car.position);
      car.root.rotation.order = 'YXZ';
      car.root.rotation.set(
        0.04,
        this.rolloverForwardYaw + (0.52 + easeOut * 0.42) * this.rolloverDir,
        Math.PI * this.rolloverDir,
      );

      // Sparks pouring from scraping roof/cab against asphalt
      if (sp < 0.92) {
        if (this.rolloverScrapeCooldown <= 0) {
          this.rolloverScrapeCooldown = 0.06;
          this.sound.playCarScrapeSparks();
        }
        this.spawnBurst(
          new THREE.Vector3(
            car.position.x + fwdX * 0.6 + (Math.random() - 0.5) * 0.9,
            groundY + 0.14,
            car.position.z + fwdZ * 0.6 + (Math.random() - 0.5) * 0.9,
          ),
          Math.random() < 0.55 ? 0xfbbf24 : 0xf97316,
          9,
          5.6,
        );
      }

      // Locked camera!
      this.camera.fov = 54;
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(this.rolloverFixedCamPos);
      this.camera.lookAt(car.position.x, groundY + 0.52, car.position.z);
    } else {
      // Phase 3: Close-up showing severely injured player bleeding with glass shards embedded in face & body -> Wasted!
      const groundY = this.getGroundHeightAt(car.position.x, car.position.z, car.position.y);
      if (!this.rolloverInjuriesShown) {
        this.rolloverInjuriesShown = true;
        this.activeVehicle = null;
        this.assassin.root.visible = true;
        setAssassinCrashInjuries(this.assassin, true);

        this.playerPos.set(
          car.position.x + rightX * 1.42 + fwdX * 0.45,
          groundY,
          car.position.z + rightZ * 1.42 + fwdZ * 0.45,
        );
        this.playerYaw = this.rolloverForwardYaw;
        this.assassin.root.position.copy(this.playerPos);
        this.assassin.root.rotation.set(0, this.playerYaw, 0);

        // Sprawled injured pose leaning beside cab
        this.assassin.pelvis.position.set(0, 0.24, 0);
        this.assassin.pelvis.rotation.set(-1.38, 0.18, 0.22);
        this.assassin.waistPivot.rotation.set(0.28, 0.12, 0);
        this.assassin.torsoPivot.rotation.set(0.24, 0, -0.1);
        this.assassin.neckPivot.rotation.set(0.25, -0.22, 0);
        this.assassin.headPivot.rotation.set(0.18, 0, 0.2);
        this.assassin.limbs.leftArm.pivot.rotation.set(-0.95, 0, 0.35);
        this.assassin.limbs.leftArm.lowerPivot.rotation.x = -1.25;
        this.assassin.limbs.rightArm.pivot.rotation.set(-0.78, 0, -0.68);
        this.assassin.limbs.rightArm.lowerPivot.rotation.x = -0.85;
        this.assassin.limbs.leftLeg.pivot.rotation.set(0.22, 0, 0.18);
        this.assassin.limbs.leftLeg.lowerPivot.rotation.x = 0.62;
        this.assassin.limbs.rightLeg.pivot.rotation.set(-0.15, 0, -0.24);
        this.assassin.limbs.rightLeg.lowerPivot.rotation.x = 0.44;

        this.sound.playBodySplatGore();
        this.spawnBloodPoolDecal(this.playerPos.x, groundY, this.playerPos.z, 1.35);
        this.spawnBurst(
          new THREE.Vector3(this.playerPos.x, groundY + 0.36, this.playerPos.z),
          0x991b1b,
          32,
          3.4,
        );
      }

      // Subtle agonizing tremor & dripping crimson blood from wounds
      const tremor = Math.sin(t * 22) * 0.035;
      this.assassin.headPivot.rotation.z = 0.2 + tremor;
      this.assassin.limbs.leftArm.lowerPivot.rotation.x = -1.25 + tremor * 1.8;
      if (Math.random() < 0.22) {
        this.spawnBurst(
          new THREE.Vector3(this.playerPos.x, groundY + 0.32, this.playerPos.z),
          0x991b1b,
          3,
          1.4,
        );
      }

      const closeP = Math.min(1, (t - 4.35) / 1.8);
      this.camera.fov = 46;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(
        this.playerPos.x + rightX * THREE.MathUtils.lerp(1.55, 1.05, closeP) - fwdX * 0.42,
        groundY + THREE.MathUtils.lerp(0.88, 0.64, closeP),
        this.playerPos.z + rightZ * THREE.MathUtils.lerp(1.55, 1.05, closeP) - fwdZ * 0.42,
      );
      this.camera.lookAt(
        this.playerPos.x,
        groundY + 0.34,
        this.playerPos.z + 0.12,
      );

      if (t >= 6.25) {
        this.rolloverCar = null;
        this.triggerWasted('crash');
      }
    }
  }

  private updateRegeneration(dt: number) {
    if (!this.isRegenerating) return;

    let highestProgress = 0;
    let anyActive = false;

    for (const id of LIMB_IDS) {
      const st = this.limbs[id];
      if (st.condition === 'intact') continue;

      anyActive = true;
      st.regenProgress = Math.min(1, st.regenProgress + dt * 0.27);
      const p = st.regenProgress;
      highestProgress = Math.max(highestProgress, p);

      if (p < 0.25) st.stage = 'bone';
      else if (p < 0.52) st.stage = 'flesh';
      else if (p < 0.78) st.stage = 'skin';
      else st.stage = 'clothing';

      if (p >= 1) {
        st.condition = 'intact';
        st.regenProgress = 0;
        st.stage = 'none';
      }
      applyAnatomicalState(this.assassin, id, st, this.totalTime);
    }

    this.health = Math.min(this.maxHealth, this.health + dt * 14);

    if (!anyActive) {
      this.isRegenerating = false;
      this.activeRegenStage = 'none';
      this.lastPlayedRegenStage = 'none';
      this.emitSnapshot();
      return;
    }

    const stage: RegenStage =
      highestProgress < 0.25
        ? 'bone'
        : highestProgress < 0.52
          ? 'flesh'
          : highestProgress < 0.78
            ? 'skin'
            : 'clothing';

    this.activeRegenStage = stage;
    if (stage !== this.lastPlayedRegenStage) {
      this.lastPlayedRegenStage = stage;
      this.sound.playRegenStage(stage);
      const col =
        stage === 'bone'
          ? 0xfef08a
          : stage === 'flesh'
            ? 0xef4444
            : stage === 'skin'
              ? 0xfdba74
              : 0x38bdf8;
      this.spawnBurst(
        this.playerPos.clone().add(new THREE.Vector3(0, 1.2, 0)),
        col,
        10,
        1.8,
      );
    }
  }

  private triggerPlayerEuphoriaKnockdown(
    impulseVel: THREE.Vector3,
    hitHeight = 0.85,
  ) {
    if (this.realismMode !== 'new' || this.isRagdoll || this.health <= 0) return;
    if (this.playerEuphoria) {
      this.playerEuphoria.recoverIfAlive = true;
      applyEuphoriaImpulse(this.playerEuphoria, impulseVel, hitHeight, this.playerYaw);
    } else {
      this.playerKnockdownRagdoll = true;
      this.weaponWheelOpen = false;
      this.crouchToggled = false;
      this.playerEuphoria = createEuphoriaState({
        worldVel: impulseVel,
        impactSpeed: impulseVel.length(),
        hitHeight,
        characterYaw: this.playerYaw,
        recoverIfAlive: true,
        startAirborne: impulseVel.y > 1.2,
      });
    }
  }

  private updatePlayer(dt: number) {
    if (this.realismMode === 'new' && this.playerKnockdownRagdoll && this.playerEuphoria) {
      this.ejectedFlightTimer += dt;
      const done = stepEuphoriaSimulation(
        this.playerEuphoria,
        dt,
        this.playerPos,
        this.playerYaw,
        (x, z, y) => this.getGroundHeightAt(x, z, y),
        (pos, r) => this.resolveCircleCollisionsWithNormal(pos, r),
        (wp, nx, nz, spd) => this.handleEuphoriaWallImpact(wp, nx, nz, spd, true),
      );
      if (this.fallDeathY !== null && this.playerPos.y < this.fallDeathY) {
        this.playerKnockdownRagdoll = false;
        this.playerEuphoria = null;
        this.triggerHighFallCinematic(-115, 0, 0, false);
        return;
      }
      applyEuphoriaToAssassinRig(this.assassin, this.playerEuphoria);
      this.assassin.root.position.copy(this.playerPos);
      this.assassin.root.rotation.y = this.playerYaw;
      updateClothPhysics(
        this.assassin,
        Math.hypot(this.playerEuphoria.vel.x, this.playerEuphoria.vel.z),
        this.playerEuphoria.lLegX.theta,
        this.playerEuphoria.rLegX.theta,
        false,
        dt,
        0,
        0,
        true,
      );
      if (done) {
        this.playerKnockdownRagdoll = false;
        this.playerEuphoria = null;
        setAssassinCrashInjuries(this.assassin, false);
        this.assassin.pelvis.position.set(0, 0.94, 0);
        this.assassin.pelvis.rotation.set(0, 0, 0);
        this.assassin.waistPivot.rotation.set(0, 0, 0);
        this.assassin.torsoPivot.rotation.set(0, 0, 0);
        this.assassin.neckPivot.rotation.set(0, 0, 0);
        this.assassin.headPivot.rotation.set(0, 0, 0);
      }
      return;
    }
    let moveX = 0;
    let moveZ = 0;
    if (!this.conversationActive) {
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ += 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ -= 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;
      if (Math.abs(this.virtualMoveX) > 0.08 || Math.abs(this.virtualMoveZ) > 0.08) {
        moveX = THREE.MathUtils.clamp(moveX + this.virtualMoveX, -1, 1);
        moveZ = THREE.MathUtils.clamp(moveZ + this.virtualMoveZ, -1, 1);
      }
    }

    const rawMag = Math.hypot(moveX, moveZ);
    const moving = rawMag > 0.08;
    const analogScale = moving ? Math.min(1, Math.max(0.35, rawMag)) : 0;
    const sprinting =
      moving &&
      !this.crouchToggled &&
      (this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight') ||
        this.virtualSprint) &&
      this.stamina > 5;

    if (sprinting) {
      this.stamina = Math.max(0, this.stamina - 20 * dt);
    } else {
      this.stamina = Math.min(100, this.stamina + 16 * dt);
    }

    const injuredLegs =
      (this.limbs.leftLeg.condition !== 'intact' ? 1 : 0) +
      (this.limbs.rightLeg.condition !== 'intact' ? 1 : 0);
    const legMult = injuredLegs === 2 ? 0.42 : injuredLegs === 1 ? 0.68 : 1.0;

    const baseSpeed = this.crouchToggled ? 3.4 : sprinting ? 9.4 : 5.8;
    const speed = moving ? baseSpeed * legMult * analogScale : 0;

    if (moving) {
      _forward.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
      _right.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
      const sway = this.drunkTimer > 0 ? Math.sin(this.totalTime * 2.4) * 0.28 : 0;
      _v1
        .set(0, 0, 0)
        .addScaledVector(_forward, moveZ)
        .addScaledVector(_right, moveX + sway)
        .normalize();

      this.playerPos.addScaledVector(_v1, speed * dt);

      const targetYaw = Math.atan2(_v1.x, _v1.z);
      let diff = targetYaw - this.playerYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.playerYaw += diff * Math.min(1, dt * 12);

      this.walkPhase += dt * (sprinting ? 13 : this.crouchToggled ? 6 : 9);
      this.footstepAccum += dt * (sprinting ? 2.7 : 1.7);
      if (this.footstepAccum >= 1) {
        this.footstepAccum = 0;
        this.sound.playFootstep(this.crouchToggled, sprinting);
      }
    } else {
      this.walkPhase = THREE.MathUtils.damp(this.walkPhase, 0, 6, dt);
    }

    const floorY = this.getGroundHeightAt(this.playerPos.x, this.playerPos.z, this.playerPos.y);
    if (this.playerPos.y > floorY) {
      this.fallPeakY = Math.max(this.fallPeakY, this.playerPos.y);
    }
    if (this.playerPos.y > floorY || this.playerVelY > 0) {
      this.playerVelY -= 18 * dt;
      this.playerPos.y += this.playerVelY * dt;
      if (this.playerPos.y <= floorY) {
        const dropHeight = this.fallPeakY - floorY;
        this.playerPos.y = floorY;
        this.playerVelY = 0;
        this.fallPeakY = floorY;
        if (this.currentMap === 'city' && dropHeight > 12.0) {
          this.triggerHighFallCinematic(floorY, this.playerPos.x, this.playerPos.z, true);
          return;
        }
      }
    } else {
      this.playerPos.y = floorY;
      this.fallPeakY = floorY;
    }

    if (this.fallDeathY !== null && this.playerPos.y < this.fallDeathY) {
      this.triggerHighFallCinematic(-115, 0, 0, false);
      return;
    }

    this.resolveCircleCollisions(this.playerPos, 0.44);
    this.assassin.root.position.copy(this.playerPos);
    this.assassin.root.rotation.y = this.playerYaw;

    const stride = moving ? Math.sin(this.walkPhase) : 0;
    const strideCos = moving ? Math.cos(this.walkPhase) : 0;
    const isNewMode = this.realismMode === 'new';
    const limpDrop =
      injuredLegs > 0 && moving ? Math.abs(Math.sin(this.walkPhase)) * 0.1 : 0;
    const cogBounce =
      isNewMode && moving && !this.crouchToggled
        ? Math.cos(this.walkPhase * 2) * (sprinting ? 0.052 : 0.025)
        : 0;

    const targetPelvisY = (this.crouchToggled ? 0.66 : 0.94) - limpDrop + cogBounce;
    this.assassin.pelvis.position.y = THREE.MathUtils.damp(
      this.assassin.pelvis.position.y,
      targetPelvisY,
      14,
      dt,
    );

    const aimingGun =
      this.equippedWeapon === 'pistol' || this.equippedWeapon === 'shotgun';
    const legAmp = this.crouchToggled ? 0.35 : sprinting ? (isNewMode ? 0.96 : 0.85) : 0.58;
    const leftLegAngle = stride * legAmp;
    const rightLegAngle = -stride * legAmp;
    this.assassin.limbs.leftLeg.pivot.rotation.x = leftLegAngle;
    this.assassin.limbs.rightLeg.pivot.rotation.x = rightLegAngle;

    const activeArm =
      this.attackCombo === 0 &&
      this.limbs.rightArm.condition !== 'severed'
        ? 'right'
        : 'left';

    if (isNewMode) {
      // Video 3 (GTA street realism) + Video 2 (athletic sprint arc) kinematics
      const swingArmDir = activeArm === 'right' ? 1 : -1;
      const punchPhase =
        this.attackAnim > 0 && !aimingGun ? THREE.MathUtils.clamp(1 - this.attackAnim, 0, 1) : 0;
      const flinching = this.playerFlinchTimer > 0 && !aimingGun;

      // Pelvis weight shift & counter-rotating spine/chest
      this.assassin.pelvis.position.x = THREE.MathUtils.damp(
        this.assassin.pelvis.position.x,
        moving ? stride * 0.024 : 0.014,
        10,
        dt,
      );
      this.assassin.pelvis.rotation.z = THREE.MathUtils.damp(
        this.assassin.pelvis.rotation.z,
        moving ? stride * (sprinting ? 0.055 : 0.038) : 0.032,
        10,
        dt,
      );
      this.assassin.pelvis.rotation.y = THREE.MathUtils.damp(
        this.assassin.pelvis.rotation.y,
        moving ? -stride * 0.09 : 0.04,
        10,
        dt,
      );

      let targetTorsoX = this.crouchToggled ? 0.42 : sprinting ? 0.3 : moving ? 0.07 : 0.03;
      let targetWaistY = moving ? stride * (sprinting ? 0.22 : 0.13) : -0.04;
      const targetWaistZ = moving ? -stride * 0.042 : -0.024;
      if (punchPhase > 0) {
        if (punchPhase < 0.26) {
          const w = punchPhase / 0.26;
          targetWaistY = -swingArmDir * 0.42 * w;
          targetTorsoX = 0.14;
        } else if (punchPhase < 0.56) {
          const w = (punchPhase - 0.26) / 0.3;
          targetWaistY = swingArmDir * THREE.MathUtils.lerp(-0.42, 0.56, w);
          targetTorsoX = 0.28 * w;
        } else {
          const w = (punchPhase - 0.56) / 0.44;
          targetWaistY = swingArmDir * 0.56 * (1 - w);
          targetTorsoX = THREE.MathUtils.lerp(0.28, 0.1, w);
        }
      } else if (flinching) {
        targetTorsoX = -0.22;
      }

      this.assassin.torsoPivot.rotation.x = THREE.MathUtils.damp(
        this.assassin.torsoPivot.rotation.x,
        targetTorsoX,
        14,
        dt,
      );
      this.assassin.waistPivot.rotation.y = THREE.MathUtils.damp(
        this.assassin.waistPivot.rotation.y,
        targetWaistY,
        14,
        dt,
      );
      this.assassin.waistPivot.rotation.z = THREE.MathUtils.damp(
        this.assassin.waistPivot.rotation.z,
        targetWaistZ,
        10,
        dt,
      );
      this.assassin.chestPivot.rotation.y = THREE.MathUtils.damp(
        this.assassin.chestPivot.rotation.y,
        moving ? stride * 0.08 : 0,
        10,
        dt,
      );
      this.assassin.chestPivot.rotation.x = THREE.MathUtils.damp(
        this.assassin.chestPivot.rotation.x,
        moving ? Math.cos(this.walkPhase * 2) * 0.03 : Math.sin(this.totalTime * 2.0) * 0.024,
        8,
        dt,
      );

      // Heel-strike -> stance cushion -> swing knee tuck -> toe-off ankle roll
      const swingCurlL = moving ? Math.max(0, strideCos) : 0;
      const swingCurlR = moving ? Math.max(0, -strideCos) : 0;
      const pushOffL = moving ? Math.max(0, -stride) : 0;
      const pushOffR = moving ? Math.max(0, stride) : 0;
      const leftKneeBend = this.crouchToggled
        ? 0.62
        : moving
          ? (sprinting ? 0.22 : 0.14) +
            swingCurlL * (sprinting ? 1.15 : 0.72) +
            pushOffL * (sprinting ? 0.55 : 0.32)
          : 0.06;
      const rightKneeBend = this.crouchToggled
        ? 0.62
        : moving
          ? (sprinting ? 0.22 : 0.14) +
            swingCurlR * (sprinting ? 1.15 : 0.72) +
            pushOffR * (sprinting ? 0.55 : 0.32)
          : 0.08;

      this.assassin.limbs.leftLeg.lowerPivot.rotation.x = THREE.MathUtils.damp(
        this.assassin.limbs.leftLeg.lowerPivot.rotation.x,
        leftKneeBend,
        16,
        dt,
      );
      this.assassin.limbs.rightLeg.lowerPivot.rotation.x = THREE.MathUtils.damp(
        this.assassin.limbs.rightLeg.lowerPivot.rotation.x,
        rightKneeBend,
        16,
        dt,
      );
      this.assassin.limbs.leftLeg.distalPivot.rotation.x = moving
        ? THREE.MathUtils.clamp(pushOffL * 0.36 - Math.max(0, stride) * 0.26, -0.3, 0.38)
        : 0;
      this.assassin.limbs.rightLeg.distalPivot.rotation.x = moving
        ? THREE.MathUtils.clamp(pushOffR * 0.36 - Math.max(0, -stride) * 0.26, -0.3, 0.38)
        : 0;

      // Arms, Elbows & Wrists (Aiming / Boxing Combo / Hit Flinch / Dynamic Sprint & Swagger)
      let lArmX = moving ? -stride * legAmp * (sprinting ? 0.85 : 0.58) : 0.04;
      let rArmX = moving ? stride * legAmp * (sprinting ? 0.85 : 0.58) : -0.02;
      let lArmZ = 0.07;
      let rArmZ = -0.07;
      let lElbow = moving
        ? sprinting
          ? -1.32 - Math.max(0, stride) * 0.32
          : -0.36 - Math.max(0, stride) * 0.42
        : -0.24;
      let rElbow = moving
        ? sprinting
          ? -1.32 - Math.max(0, -stride) * 0.32
          : -0.36 - Math.max(0, -stride) * 0.42
        : -0.26;

      if (aimingGun) {
        lArmX = -Math.PI * 0.32;
        lArmZ = -0.32;
        lElbow = -0.95;
        rArmX = -Math.PI * 0.44 + (this.attackAnim > 0 ? 0.18 : 0);
        rArmZ = -0.04;
        rElbow = -0.34 + (this.attackAnim > 0 ? -0.18 : 0);
      } else if (punchPhase > 0) {
        let strikeArmX = -0.95;
        let strikeArmZ = -0.15;
        let strikeElbow = -1.65;
        if (punchPhase < 0.26) {
          const w = punchPhase / 0.26;
          strikeArmX = THREE.MathUtils.lerp(-0.95, 0.32, w);
          strikeArmZ = -0.34 * w;
          strikeElbow = -1.55;
        } else if (punchPhase < 0.56) {
          const w = (punchPhase - 0.26) / 0.3;
          strikeArmX = THREE.MathUtils.lerp(0.32, -1.52, w);
          strikeArmZ = -0.34 * (1 - w);
          strikeElbow = THREE.MathUtils.lerp(-1.55, -0.14, w);
        } else {
          const w = (punchPhase - 0.56) / 0.44;
          strikeArmX = THREE.MathUtils.lerp(-1.52, -0.88, w);
          strikeElbow = THREE.MathUtils.lerp(-0.14, -1.45, w);
        }
        if (activeArm === 'right') {
          rArmX = strikeArmX;
          rArmZ = strikeArmZ;
          rElbow = strikeElbow;
          lArmX = -1.18;
          lArmZ = 0.12;
          lElbow = -1.72;
        } else {
          lArmX = strikeArmX;
          lArmZ = -strikeArmZ;
          lElbow = strikeElbow;
          rArmX = -1.18;
          rArmZ = -0.12;
          rElbow = -1.72;
        }
      } else if (flinching) {
        lArmX = -1.25;
        rArmX = -1.2;
        lElbow = -1.62;
        rElbow = -1.58;
      }

      this.assassin.limbs.leftArm.pivot.rotation.x = THREE.MathUtils.damp(
        this.assassin.limbs.leftArm.pivot.rotation.x,
        lArmX,
        18,
        dt,
      );
      this.assassin.limbs.rightArm.pivot.rotation.x = THREE.MathUtils.damp(
        this.assassin.limbs.rightArm.pivot.rotation.x,
        rArmX,
        18,
        dt,
      );
      this.assassin.limbs.leftArm.pivot.rotation.z = THREE.MathUtils.damp(
        this.assassin.limbs.leftArm.pivot.rotation.z,
        lArmZ,
        14,
        dt,
      );
      this.assassin.limbs.rightArm.pivot.rotation.z = THREE.MathUtils.damp(
        this.assassin.limbs.rightArm.pivot.rotation.z,
        rArmZ,
        14,
        dt,
      );
      this.assassin.limbs.leftArm.lowerPivot.rotation.x = THREE.MathUtils.damp(
        this.assassin.limbs.leftArm.lowerPivot.rotation.x,
        lElbow,
        18,
        dt,
      );
      this.assassin.limbs.rightArm.lowerPivot.rotation.x = THREE.MathUtils.damp(
        this.assassin.limbs.rightArm.lowerPivot.rotation.x,
        rElbow,
        18,
        dt,
      );
      this.assassin.limbs.leftArm.distalPivot.rotation.x =
        moving && !aimingGun && punchPhase === 0 ? stride * 0.14 : 0;
      this.assassin.limbs.rightArm.distalPivot.rotation.x =
        moving && !aimingGun && punchPhase === 0 ? -stride * 0.14 : 0;

      // Neck & Head stabilization + camera look tracking
      let headLookDiff = this.camYaw + Math.PI - this.playerYaw;
      while (headLookDiff > Math.PI) headLookDiff -= Math.PI * 2;
      while (headLookDiff < -Math.PI) headLookDiff += Math.PI * 2;
      const clampedNeck = THREE.MathUtils.clamp(headLookDiff, -0.58, 0.58);
      this.assassin.neckPivot.rotation.y = THREE.MathUtils.damp(
        this.assassin.neckPivot.rotation.y,
        clampedNeck * 0.55 - (moving ? stride * 0.08 : 0),
        9,
        dt,
      );
      this.assassin.headPivot.rotation.y = THREE.MathUtils.damp(
        this.assassin.headPivot.rotation.y,
        clampedNeck * 0.45,
        9,
        dt,
      );
      const targetHeadX = flinching
        ? -0.34
        : -THREE.MathUtils.clamp(this.camPitch * 0.35, -0.3, 0.3) -
          (sprinting ? 0.18 : 0);
      this.assassin.headPivot.rotation.x = THREE.MathUtils.damp(
        this.assassin.headPivot.rotation.x,
        targetHeadX,
        10,
        dt,
      );
    } else {
      // Classic Old mode: original stiff joints
      const slashSwing =
        this.attackAnim > 0 ? Math.sin(this.attackAnim * Math.PI) * 1.85 : 0;
      this.assassin.pelvis.position.x = 0;
      this.assassin.pelvis.rotation.y = 0;
      this.assassin.pelvis.rotation.z = 0;
      this.assassin.torsoPivot.rotation.x = THREE.MathUtils.damp(
        this.assassin.torsoPivot.rotation.x,
        this.crouchToggled ? 0.4 : sprinting ? 0.22 : 0.05,
        10,
        dt,
      );
      this.assassin.limbs.leftArm.pivot.rotation.x =
        -stride * legAmp * 0.7 - (activeArm === 'left' ? slashSwing : 0);
      this.assassin.limbs.rightArm.pivot.rotation.x = aimingGun
        ? -Math.PI * 0.44 + (this.attackAnim > 0 ? 0.18 : 0)
        : stride * legAmp * 0.7 - (activeArm === 'right' ? slashSwing : 0);
      this.assassin.limbs.leftLeg.lowerPivot.rotation.x = 0;
      this.assassin.limbs.rightLeg.lowerPivot.rotation.x = 0;
      this.assassin.limbs.leftLeg.distalPivot.rotation.x = 0;
      this.assassin.limbs.rightLeg.distalPivot.rotation.x = 0;
      this.assassin.limbs.leftArm.lowerPivot.rotation.x = 0;
      this.assassin.limbs.rightArm.lowerPivot.rotation.x = 0;
      this.assassin.limbs.leftArm.distalPivot.rotation.x = 0;
      this.assassin.limbs.rightArm.distalPivot.rotation.x = 0;
      this.assassin.limbs.leftArm.pivot.rotation.z = 0;
      this.assassin.limbs.rightArm.pivot.rotation.z = 0;
      this.assassin.waistPivot.rotation.set(0, 0, 0);
      this.assassin.chestPivot.rotation.set(0, 0, 0);
      this.assassin.neckPivot.rotation.set(0, 0, 0);
      this.assassin.headPivot.rotation.set(0, 0, 0);
    }

    const yawRate = dt > 0.0001 ? (this.playerYaw - this.prevPlayerYaw) / dt : 0;
    this.prevPlayerYaw = this.playerYaw;

    // Anti-clipping cloth simulation for coat tails
    updateClothPhysics(
      this.assassin,
      speed,
      leftLegAngle,
      rightLegAngle,
      this.crouchToggled,
      dt,
      yawRate,
      this.playerVelY,
      false,
    );
  }

  private updateProjectiles(dt: number) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.position.addScaledVector(p.velocity, dt);
      p.mesh.position.copy(p.position);

      let remove = p.life <= 0 || p.position.y < 0;

      // Check storefront destructible glass hit
      if (!remove) {
        for (const glass of this.destructibleGlass) {
          if (glass.shattered) continue;
          if (
            p.position.y >= glass.minY &&
            p.position.y <= glass.maxY &&
            p.position.x >= glass.minX - 0.18 &&
            p.position.x <= glass.maxX + 0.18 &&
            p.position.z >= glass.minZ - 0.18 &&
            p.position.z <= glass.maxZ + 0.18
          ) {
            this.shatterGlassPane(glass);
            remove = true;
            break;
          }
        }
      }

      // Check vehicle glass / body hit
      if (!remove) {
        for (const car of this.vehicles) {
          if (car === this.activeVehicle) continue;
          const dx = p.position.x - car.position.x;
          const dz = p.position.z - car.position.z;
          if (dx * dx + dz * dz < 4.5 && p.position.y < 1.65) {
            if (car.isNpcTraffic) {
              car.isNpcTraffic = false;
              car.speed = 0;
              car.driverModel.visible = false;
            }
            this.damageVehicleAt(car, 10, p.position.y > 0.9 ? 'glass' : 'front');
            remove = true;
            break;
          }
        }
      }

      // Check Airliner Fuselage Wall Hit during Flight 409 Wanted Incident!
      if (!remove && this.currentMap === 'plane_incident' && this.planeWalls.length > 0) {
        for (const pw of this.planeWalls) {
          if (
            p.position.x >= pw.minX &&
            p.position.x <= pw.maxX &&
            p.position.y >= pw.minY &&
            p.position.y <= pw.maxY &&
            p.position.z >= pw.minZ &&
            p.position.z <= pw.maxZ
          ) {
            this.scene.remove(p.mesh);
            this.projectiles.splice(i, 1);
            this.triggerPlaneCrashExplosion();
            return;
          }
        }
      }

      if (!remove) {
        for (const c of this.colliders) {
          const minY = c.minY ?? 0;
          if (c.height < 0) continue;
          if (
            p.position.y >= minY &&
            p.position.y <= c.height &&
            p.position.x >= c.minX &&
            p.position.x <= c.maxX &&
            p.position.z >= c.minZ &&
            p.position.z <= c.maxZ
          ) {
            this.spawnBurst(p.position, 0xfbbf24, 6, 2.0);
            remove = true;
            break;
          }
        }
      }

      if (!remove && p.fromPlayer) {
        for (const npc of this.npcs) {
          if (npc.alertState === 'eliminated' || npc.isCompanion) continue;
          const dx = p.position.x - npc.position.x;
          const dz = p.position.z - npc.position.z;
          if (
            dx * dx + dz * dz < 0.44 &&
            p.position.y >= npc.position.y + 0.15 &&
            p.position.y <= npc.position.y + 1.88
          ) {
            const hitDir = p.velocity.clone().setY(0).normalize();
            if (this.realismMode === 'new') {
              const zone = this.determineProjectileHitZone(npc, p.position);
              const hitKind: 'blade' | 'firearm' = p.isBlade ? 'blade' : 'firearm';
              const zoneDmg =
                npc.isThroatCollapsed
                  ? 95
                  : zone === 'head'
                    ? Math.max(p.damage * 2.2, 130)
                    : zone === 'neck'
                      ? p.isBlade
                        ? 44
                        : 46
                      : zone === 'leftArm' || zone === 'rightArm'
                        ? p.isBlade
                          ? 32
                          : 28
                        : zone === 'leftLeg' || zone === 'rightLeg'
                          ? p.isBlade
                            ? 34
                            : 26
                          : p.isBlade
                            ? 42
                            : Math.min(p.damage, 42);
              this.damageNpc(npc, zoneDmg, p.isSilent, hitDir, hitKind, zone);
            } else {
              const dmg = p.isSilent ? Math.max(p.damage, 125) : p.damage;
              this.damageNpc(npc, dmg, p.isSilent, hitDir);
            }
            remove = true;
            break;
          }
        }
      } else if (!remove && !p.fromPlayer && !this.activeVehicle) {
        const dx = p.position.x - this.playerPos.x;
        const dz = p.position.z - this.playerPos.z;
        const maxH = this.playerPos.y + (this.crouchToggled ? 1.2 : 1.78);
        if (
          dx * dx + dz * dz < 0.36 &&
          p.position.y >= this.playerPos.y + 0.1 &&
          p.position.y <= maxH
        ) {
          const hitDir = p.velocity.clone().setY(0);
          if (hitDir.lengthSq() > 0.001) {
            hitDir.normalize().multiplyScalar(5.2);
          }
          const relH = THREE.MathUtils.clamp(p.position.y - this.playerPos.y, 0.25, 1.72);
          this.onPlayerHit(p.damage, hitDir, relH);
          remove = true;
        }
      }

      if (remove) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  private onPlayerHit(
    damage: number,
    impulseVel?: THREE.Vector3,
    hitHeight = 1.22,
  ) {
    if (this.isRagdoll || this.activeCinematic !== 'none') return;
    if (impulseVel) {
      this.playerLastHitVel.copy(impulseVel);
    } else {
      this.playerLastHitVel.set(
        -Math.sin(this.playerYaw) * 3.4,
        0.4,
        -Math.cos(this.playerYaw) * 3.4,
      );
    }
    this.playerLastHitHeight = hitHeight;
    if (this.realismMode === 'new' && this.playerEuphoria && impulseVel) {
      applyEuphoriaImpulse(this.playerEuphoria, impulseVel, hitHeight, this.playerYaw);
    }

    // Non-lethal Police Taze/Arrest when Wanted and near an officer on City/Coast/Sky
    const policeClose = this.npcs.some(
      (n) =>
        n.role === 'police' &&
        n.alertState !== 'eliminated' &&
        n.position.distanceTo(this.playerPos) < 16,
    );
    if (
      this.wantedLevel >= 1 &&
      policeClose &&
      this.health - damage <= 16 &&
      this.currentMap !== 'plane_incident' &&
      this.currentMap !== 'prison'
    ) {
      this.arrestPlayer();
      return;
    }

    // Body Armor absorbs up to 65% of incoming damage
    let netDamage = damage;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, Math.round(damage * 0.65));
      this.armor = Math.max(0, this.armor - absorbed);
      netDamage = Math.max(1, damage - absorbed);
    }

    this.health = Math.max(0, this.health - netDamage);
    this.spawnBurst(
      this.playerPos.clone().add(new THREE.Vector3(0, 1.2, 0)),
      0xdc2626,
      12,
      2.8,
    );

    const roll = Math.random();
    if (roll < 0.42) {
      const intactLimbs = LIMB_IDS.filter(
        (id) => this.limbs[id].condition === 'intact',
      );
      if (intactLimbs.length > 0) {
        const chosen =
          intactLimbs[Math.floor(Math.random() * intactLimbs.length)];
        const sever = chosen !== 'torso' && Math.random() < 0.45;
        this.applyLimbTrauma(chosen, sever ? 'severed' : 'fractured');
      }
    }

    if (this.health <= 0) {
      this.triggerWasted('combat');
    } else if (this.realismMode === 'new') {
      this.playerFlinchTimer = 0.34;
    }
  }

  private updatePoliceResponse(dt: number) {
    const d = this.policeDispatch;

    if (!d.active) {
      const fighters = this.npcs.filter(
        (n) =>
          n.alertState === 'fighting' &&
          !n.isPlayerFighter &&
          !n.disposed,
      );
      if (fighters.length >= 2) {
        const f1 = fighters[0];
        const f2 =
          fighters.find((f) => f.id === f1.fightTargetId) ?? fighters[1];
        const cruiser =
          this.vehicles.find(
            (v) => v.isPoliceCruiser && v !== this.activeVehicle,
          ) ?? null;

        d.active = true;
        d.stage = 'driving';
        d.timer = 0;
        d.sirenCooldown = 0;
        d.fighterIds = [f1.id, f2.id];
        d.officerIds = [];
        d.cruiser = cruiser;
        d.fightSpot.copy(f1.position).lerp(f2.position, 0.5);

        if (cruiser) {
          cruiser.isNpcTraffic = false;
          cruiser.driverModel.visible = true;
          const col = this.colliders[cruiser.colliderIndex];
          if (col) col.height = -1;
        }
        this.sound.playPoliceSiren();
        this.emitSnapshot();
      }
      return;
    }

    d.timer += dt;
    d.sirenCooldown -= dt;

    // Flash LCPD cruiser red/blue lightbars while active
    if (d.cruiser?.lightbarRed && d.cruiser?.lightbarBlue) {
      const redOn = Math.floor(this.totalTime * 9) % 2 === 0;
      (d.cruiser.lightbarRed.material as THREE.MeshStandardMaterial).emissiveIntensity =
        redOn ? 3.2 : 0.2;
      (d.cruiser.lightbarBlue.material as THREE.MeshStandardMaterial).emissiveIntensity =
        redOn ? 0.2 : 3.2;
    }

    const f1 = d.fighterIds
      ? this.npcs.find((n) => n.id === d.fighterIds![0])
      : undefined;
    const f2 = d.fighterIds
      ? this.npcs.find((n) => n.id === d.fighterIds![1])
      : undefined;

    if (!f1 || !f2 || f1.alertState === 'eliminated' || f2.alertState === 'eliminated') {
      d.active = false;
      d.stage = 'idle';
      if (d.cruiser?.lightbarRed && d.cruiser?.lightbarBlue) {
        (d.cruiser.lightbarRed.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.2;
        (d.cruiser.lightbarBlue.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.2;
      }
      this.emitSnapshot();
      return;
    }

    d.fightSpot.copy(f1.position).lerp(f2.position, 0.5);

    if (d.stage === 'driving') {
      if (d.sirenCooldown <= 0) {
        d.sirenCooldown = 1.9;
        this.sound.playPoliceSiren();
      }
      const cruiser = d.cruiser;
      let arrived = d.timer > 4.2;
      if (cruiser) {
        const dx = d.fightSpot.x - cruiser.position.x;
        const dz = d.fightSpot.z - cruiser.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 6.8 && d.timer <= 4.2) {
          const desiredYaw = Math.atan2(dx, dz);
          cruiser.yaw = this.dampAngle(cruiser.yaw, desiredYaw, 5.5, dt);
          cruiser.speed = 13.5;
          cruiser.position.x += Math.sin(cruiser.yaw) * cruiser.speed * dt;
          cruiser.position.z += Math.cos(cruiser.yaw) * cruiser.speed * dt;
          for (const w of cruiser.wheels) {
            w.rotation.x += (cruiser.speed * dt) / 0.34;
          }
          cruiser.root.position.copy(cruiser.position);
          cruiser.root.rotation.y = cruiser.yaw;
        } else {
          arrived = true;
          cruiser.speed = 0;
          cruiser.driverModel.visible = false;
          const halfX =
            Math.abs(Math.cos(cruiser.yaw)) * 1.05 +
            Math.abs(Math.sin(cruiser.yaw)) * 2.2;
          const halfZ =
            Math.abs(Math.sin(cruiser.yaw)) * 1.05 +
            Math.abs(Math.cos(cruiser.yaw)) * 2.2;
          const col = this.colliders[cruiser.colliderIndex];
          if (col) {
            col.minX = cruiser.position.x - halfX;
            col.maxX = cruiser.position.x + halfX;
            col.minZ = cruiser.position.z - halfZ;
            col.maxZ = cruiser.position.z + halfZ;
            col.height = 1.58;
          }
        }
      }

      if (arrived) {
        const basePos = cruiser ? cruiser.position : d.fightSpot;
        const yaw = cruiser ? cruiser.yaw : 0;
        const off1 = new THREE.Vector3(
          basePos.x + Math.cos(yaw) * 1.9,
          this.getGroundHeightAt(basePos.x, basePos.z),
          basePos.z - Math.sin(yaw) * 1.9,
        );
        const off2 = new THREE.Vector3(
          basePos.x - Math.cos(yaw) * 1.9,
          this.getGroundHeightAt(basePos.x, basePos.z),
          basePos.z + Math.sin(yaw) * 1.9,
        );
        const stamp = Math.floor(performance.now());
        const o1 = this.spawnDynamicStreetNpc(
          `officer_1_${stamp}`,
          'Officer Miller (LCPD)',
          'police',
          off1,
          Math.atan2(d.fightSpot.x - off1.x, d.fightSpot.z - off1.z),
          { isPoliceOfficer: true },
        );
        const o2 = this.spawnDynamicStreetNpc(
          `officer_2_${stamp}`,
          'Officer Grant (LCPD)',
          'police',
          off2,
          Math.atan2(d.fightSpot.x - off2.x, d.fightSpot.z - off2.z),
          { isPoliceOfficer: true },
        );
        d.officerIds = [o1.id, o2.id];
        d.stage = 'halting';
        d.timer = 0;

        // Break up the fight immediately!
        f1.alertState = 'arrested';
        f2.alertState = 'arrested';
        this.speakNpc(o1, 'police_halt');
      }
    } else if (d.stage === 'halting') {
      for (let i = 0; i < d.officerIds.length; i++) {
        const off = this.npcs.find((n) => n.id === d.officerIds[i]);
        if (!off) continue;
        const stopDist = i === 0 ? 3.1 : 3.6;
        _v1.subVectors(d.fightSpot, off.position).setY(0);
        if (_v1.length() > stopDist) {
          _v1.normalize();
          off.position.addScaledVector(_v1, 3.6 * dt);
          off.walkPhase += dt * 8;
        }
        off.yaw = Math.atan2(d.fightSpot.x - off.position.x, d.fightSpot.z - off.position.z);
        off.rig.root.position.copy(off.position);
        off.rig.root.rotation.y = off.yaw;
      }
      if (d.timer >= 1.8) {
        d.stage = 'blame_1';
        d.timer = 0;
        this.speakNpc(f1, 'fight_blame_1');
      }
    } else if (d.stage === 'blame_1') {
      const o1 = this.npcs.find((n) => n.id === d.officerIds[0]);
      if (o1) {
        f1.yaw = Math.atan2(o1.position.x - f1.position.x, o1.position.z - f1.position.z);
      }
      if (d.timer >= 2.6) {
        d.stage = 'blame_2';
        d.timer = 0;
        this.speakNpc(f2, 'fight_blame_2');
      }
    } else if (d.stage === 'blame_2') {
      const o1 = this.npcs.find((n) => n.id === d.officerIds[0]);
      if (o1) {
        f2.yaw = Math.atan2(o1.position.x - f2.position.x, o1.position.z - f2.position.z);
      }
      if (d.timer >= 2.7) {
        d.stage = 'arresting';
        d.timer = 0;
        const o1Ref = this.npcs.find((n) => n.id === d.officerIds[0]);
        if (o1Ref) this.speakNpc(o1Ref, 'police_arrest');
      }
    } else if (d.stage === 'arresting') {
      if (d.timer >= 2.2) {
        d.stage = 'escorting';
        d.timer = 0;
      }
    } else if (d.stage === 'escorting') {
      const targetPos = d.cruiser ? d.cruiser.position : d.fightSpot;
      for (const npc of [f1, f2]) {
        _v1.subVectors(targetPos, npc.position).setY(0);
        if (_v1.length() > 2.4) {
          _v1.normalize();
          npc.position.addScaledVector(_v1, 2.2 * dt);
          npc.yaw = Math.atan2(_v1.x, _v1.z);
          npc.walkPhase += dt * 5;
        }
      }
      for (const oid of d.officerIds) {
        const off = this.npcs.find((n) => n.id === oid);
        if (!off) continue;
        _v1.subVectors(targetPos, off.position).setY(0);
        if (_v1.length() > 2.8) {
          _v1.normalize();
          off.position.addScaledVector(_v1, 2.2 * dt);
          off.yaw = Math.atan2(_v1.x, _v1.z);
          off.walkPhase += dt * 5;
        }
      }

      if (d.timer >= 4.2) {
        // Record arrested street fighters into Precinct Bail Roster!
        for (const fid of d.fighterIds ?? []) {
          const fn = this.npcs.find((n) => n.id === fid);
          if (fn && !this.arrestedFighters.some((r) => r.id === fn.id)) {
            this.arrestedFighters.push({
              id: fn.id,
              name: fn.name,
              bailCost: 150,
            });
          }
        }
        for (const id of [...(d.fighterIds ?? []), ...d.officerIds]) {
          const npc = this.npcs.find((n) => n.id === id);
          if (npc) {
            npc.rig.root.visible = false;
            npc.disposed = true;
            npc.alertState = 'eliminated';
          }
        }
        if (d.cruiser?.lightbarRed && d.cruiser?.lightbarBlue) {
          (d.cruiser.lightbarRed.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.2;
          (d.cruiser.lightbarBlue.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.2;
        }
        d.active = false;
        d.stage = 'idle';
        this.emitSnapshot();
      }
    }
  }

  private updateHotelElevatorAnimation(rawDt: number) {
    const step = 5.2 * rawDt;
    if (this.elevatorPhase === 'closing') {
      this.elevatorDoorProgress = Math.max(0, this.elevatorDoorProgress - rawDt * 2.8);
      if (this.elevatorDoorProgress <= 0) {
        this.elevatorPhase = 'moving';
      }
    } else if (this.elevatorPhase === 'moving') {
      const diff = this.elevatorTargetY - this.elevatorCurrentY;
      if (Math.abs(diff) <= step) {
        this.elevatorCurrentY = this.elevatorTargetY;
        this.elevatorPhase = 'opening';
        this.sound.playElevatorDing();
        this.spawnBurst(
          this.playerPos.clone().add(new THREE.Vector3(0, 1.2, 0)),
          0x38bdf8,
          12,
          2.0,
        );
      } else {
        this.elevatorCurrentY += Math.sign(diff) * step;
      }
      this.playerPos.y = this.elevatorCurrentY;
      this.assassin.root.position.copy(this.playerPos);
    } else if (this.elevatorPhase === 'opening') {
      this.elevatorDoorProgress = Math.min(1, this.elevatorDoorProgress + rawDt * 2.8);
      if (this.elevatorDoorProgress >= 1) {
        this.elevatorPhase = 'idle';
        this.elevatorRiding = false;
        this.emitSnapshot();
      }
    }

    if (this.hotelVex?.elevatorCabinGroup) {
      this.hotelVex.elevatorCabinGroup.position.y = this.elevatorCurrentY;
      const offset = 0.46 + this.elevatorDoorProgress * 0.56;
      this.hotelVex.elevatorDoorL.position.x = -offset;
      this.hotelVex.elevatorDoorR.position.x = offset;
    }
  }

  private updatePlaneThreatCinematic(rawDt: number) {
    this.cinematicTimer += rawDt;
    const t = this.cinematicTimer;

    if (this.realismMode !== 'new') {
      if (!this.marshalThreatSpoken && t >= 0.45) {
        this.marshalThreatSpoken = true;
        const lead = this.npcs.find((n) => n.role === 'marshal');
        if (lead) {
          this.speakNpc(lead, 'marshal_threat');
        } else {
          this.sound.speak('marshal_threat', { force: true });
        }
      }

      this.assassin.root.position.copy(this.playerPos);
      this.assassin.root.rotation.y = Math.PI;
      this.assassin.limbs.rightArm.pivot.rotation.x = -Math.PI * 0.42;

      for (const m of this.npcs) {
        if (m.role !== 'marshal') continue;
        m.yaw = 0;
        m.rig.root.position.copy(m.position);
        m.rig.root.rotation.y = 0;
        m.rig.rightArm.rotation.x = -Math.PI * 0.48;
      }

      const sweep = Math.min(1, t / 3.0);
      this.camera.fov = 52;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(
        THREE.MathUtils.lerp(1.4, -1.2, sweep),
        1.75,
        THREE.MathUtils.lerp(4.0, 9.2, sweep),
      );
      this.camera.lookAt(0, 1.35, -6.0);

      if (t >= 3.1) {
        this.activeCinematic = 'none';
        this.camera.fov = 58;
        this.camera.updateProjectionMatrix();
        for (const m of this.npcs) {
          if (m.role === 'marshal') {
            m.alertState = 'combat';
            m.lastKnownPlayerPos = this.playerPos.clone();
            m.alertTimer = 30;
            m.attackCooldown = 1.1;
          }
        }
        this.requestPointerLock();
        this.emitSnapshot();
      }
      return;
    }

    // NEW MODE: Player seated casually with arms behind head -> Two LCPD Police Officers board ->
    // Player looks at them slowly, turns head away, then quickly snaps gaze back startled,
    // pulling arms down from behind head and sitting upright!
    const officers = this.npcs.filter((n) => n.role === 'marshal');
    const seatX = -1.82;
    const seatZ = 11.56;

    // 1. Hide pistol while lounging seated; pull pistol when stepping into aisle at 5.05s
    setAssassinWeaponVisual(
      this.assassin,
      t >= 5.05 ? 'pistol' : 'unarmed',
      null,
    );

    if (t < 5.05) {
      this.playerPos.set(seatX, 0, seatZ);
      this.playerYaw = Math.PI;
    } else {
      const standP = THREE.MathUtils.clamp((t - 5.05) / 0.4, 0, 1);
      const standEase = standP * standP * (3 - 2 * standP);
      this.playerPos.set(
        THREE.MathUtils.lerp(seatX, 0, standEase),
        0,
        THREE.MathUtils.lerp(seatZ, 11.8, standEase),
      );
      this.playerYaw = Math.PI;
    }
    this.assassin.root.position.copy(this.playerPos);
    this.assassin.root.rotation.y = this.playerYaw;

    // Seated vs upright blend
    const isSeated = t < 5.05;
    if (isSeated) {
      this.assassin.pelvis.position.set(0, 0.56, 0);
      this.assassin.pelvis.rotation.set(0, 0, 0);
      this.assassin.limbs.leftLeg.pivot.rotation.set(-1.45, 0, 0.08);
      this.assassin.limbs.rightLeg.pivot.rotation.set(-1.45, 0, -0.08);
      this.assassin.limbs.leftLeg.lowerPivot.rotation.set(1.45, 0, 0);
      this.assassin.limbs.rightLeg.lowerPivot.rotation.set(1.45, 0, 0);
    } else {
      const standP = THREE.MathUtils.clamp((t - 5.05) / 0.4, 0, 1);
      this.assassin.pelvis.position.set(0, THREE.MathUtils.lerp(0.56, 0.94, standP), 0);
      this.assassin.limbs.leftLeg.pivot.rotation.set(THREE.MathUtils.lerp(-1.45, 0, standP), 0, 0);
      this.assassin.limbs.rightLeg.pivot.rotation.set(THREE.MathUtils.lerp(-1.45, 0, standP), 0, 0);
      this.assassin.limbs.leftLeg.lowerPivot.rotation.set(THREE.MathUtils.lerp(1.45, 0.06, standP), 0, 0);
      this.assassin.limbs.rightLeg.lowerPivot.rotation.set(THREE.MathUtils.lerp(1.45, 0.06, standP), 0, 0);
    }

    // Arms behind head -> pulled down briskly at 3.95s..4.35s while sitting upright!
    let armsBehind = 1.0;
    let sitUpright = 0.0;
    if (t >= 3.95 && t < 5.05) {
      const pPull = THREE.MathUtils.clamp((t - 3.95) / 0.36, 0, 1);
      const snap = 1 - Math.pow(1 - pPull, 3);
      armsBehind = 1.0 - snap;
      sitUpright = snap;
    } else if (t >= 5.05) {
      armsBehind = 0.0;
      sitUpright = 1.0;
    }

    // Recline torso back (-0.22) while relaxed -> sit upright (+0.06) when startled!
    this.assassin.waistPivot.rotation.set(0, 0, 0);
    this.assassin.torsoPivot.rotation.set(
      THREE.MathUtils.lerp(-0.22, 0.06, sitUpright),
      0,
      0,
    );
    this.assassin.chestPivot.rotation.set(0, 0, 0);

    // Arms behind head vs hands down at sides/lap
    const armX = THREE.MathUtils.lerp(-0.18, -2.52, armsBehind);
    const armZ = THREE.MathUtils.lerp(0.14, 0.56, armsBehind);
    const elbowX = THREE.MathUtils.lerp(-0.68, -1.88, armsBehind);
    const elbowZ = THREE.MathUtils.lerp(0.06, -0.44, armsBehind);

    if (t < 5.05) {
      this.assassin.limbs.leftArm.pivot.rotation.set(armX, 0, armZ);
      this.assassin.limbs.rightArm.pivot.rotation.set(armX, 0, -armZ);
      this.assassin.limbs.leftArm.lowerPivot.rotation.set(elbowX, 0, elbowZ);
      this.assassin.limbs.rightArm.lowerPivot.rotation.set(elbowX, 0, -elbowZ);
    } else {
      const standP = THREE.MathUtils.clamp((t - 5.05) / 0.4, 0, 1);
      this.assassin.limbs.leftArm.pivot.rotation.set(-0.25, 0, 0.12);
      this.assassin.limbs.rightArm.pivot.rotation.set(
        THREE.MathUtils.lerp(-0.18, -Math.PI * 0.42, standP),
        0,
        -0.06,
      );
      this.assassin.limbs.leftArm.lowerPivot.rotation.set(-0.45, 0, 0);
      this.assassin.limbs.rightArm.lowerPivot.rotation.set(-0.34, 0, 0);
    }

    // Head turn sequence:
    // 0..2.25s: looking ahead (0)
    // 2.25..3.15s: looks slowly toward boarding police in aisle (-0.68)
    // 3.15..3.95s: turns head slowly away toward window (+0.48)
    // 3.95..4.22s: quickly snaps gaze back toward the officers (-0.78), startled chin lift!
    let headTurn = 0;
    let headPitch = 0.04;
    if (t >= 2.25 && t < 3.15) {
      const p = (t - 2.25) / 0.9;
      const ease = p * p * (3 - 2 * p);
      headTurn = THREE.MathUtils.lerp(0, -0.68, ease);
      headPitch = THREE.MathUtils.lerp(0.04, -0.05, ease);
    } else if (t >= 3.15 && t < 3.95) {
      const p = (t - 3.15) / 0.8;
      const ease = p * p * (3 - 2 * p);
      headTurn = THREE.MathUtils.lerp(-0.68, 0.48, ease);
      headPitch = THREE.MathUtils.lerp(-0.05, 0.05, ease);
    } else if (t >= 3.95) {
      const p = THREE.MathUtils.clamp((t - 3.95) / 0.24, 0, 1);
      const snap = 1 - Math.pow(1 - p, 4);
      headTurn = THREE.MathUtils.lerp(0.48, -0.76, snap);
      const startleJolt = p < 0.7 ? Math.sin((p / 0.7) * Math.PI) * -0.14 : -0.06;
      headPitch = startleJolt;
      if (t >= 5.05) {
        const pReset = THREE.MathUtils.clamp((t - 5.05) / 0.4, 0, 1);
        headTurn = THREE.MathUtils.lerp(-0.76, 0, pReset);
        headPitch = THREE.MathUtils.lerp(-0.06, 0, pReset);
      }
    }
    this.assassin.neckPivot.rotation.set(0, headTurn * 0.55, 0);
    this.assassin.headPivot.rotation.set(headPitch, headTurn * 0.45, 0);

    // Two police officers board from forward door at t = 1.05s and walk down aisle!
    const boardWalk = t < 1.05 ? 0 : THREE.MathUtils.clamp((t - 1.05) / 3.1, 0, 1);
    officers.forEach((m, idx) => {
      const startZ = idx === 0 ? -15.0 : -15.8;
      const endZ = idx === 0 ? -3.4 : -5.1;
      const xPos = idx === 0 ? -0.42 : 0.42;
      m.position.set(xPos, 0, THREE.MathUtils.lerp(startZ, endZ, boardWalk));
      m.yaw = 0;
      m.rig.root.position.copy(m.position);
      m.rig.root.rotation.y = 0;

      if (t >= 1.05 && t < 4.15) {
        const w = t * 7.2 + idx * 1.4;
        const s = Math.sin(w) * 0.52;
        m.rig.leftLeg.rotation.x = s;
        m.rig.rightLeg.rotation.x = -s;
        m.rig.leftKnee.rotation.x = 0.16 + Math.max(0, -Math.cos(w)) * 0.65;
        m.rig.rightKnee.rotation.x = 0.16 + Math.max(0, Math.cos(w)) * 0.65;
        m.rig.leftArm.rotation.x = -s * 0.45;
        m.rig.rightArm.rotation.x = t > 3.6 ? -Math.PI * 0.44 : s * 0.45;
        m.rig.leftForearm.rotation.x = -0.35;
        m.rig.rightForearm.rotation.x = -0.42;
        m.rig.neckPivot.rotation.y = Math.sin(t * 2.1 + idx) * 0.42;
      } else {
        m.rig.leftLeg.rotation.x = 0;
        m.rig.rightLeg.rotation.x = 0;
        m.rig.leftKnee.rotation.x = 0.08;
        m.rig.rightKnee.rotation.x = 0.08;
        m.rig.leftArm.rotation.x = -0.2;
        m.rig.rightArm.rotation.x = -Math.PI * 0.48;
        m.rig.leftForearm.rotation.x = -0.35;
        m.rig.rightForearm.rotation.x = -0.32;
        m.rig.neckPivot.rotation.y = -0.18;
      }
    });

    if (!this.marshalThreatSpoken && t >= 4.05) {
      this.marshalThreatSpoken = true;
      const lead = officers[0];
      if (lead) {
        this.speakNpc(lead, 'marshal_threat');
      } else {
        this.sound.speak('marshal_threat', { force: true });
      }
    }

    // Camera beats matching the sequence
    this.camera.fov = t >= 2.25 && t < 5.05 ? 46 : 54;
    this.camera.updateProjectionMatrix();
    if (t < 1.05) {
      // Relaxed seated shot showing arms folded behind head
      this.camera.position.set(-0.52, 1.32, 9.25);
      this.camera.lookAt(-1.78, 1.14, 11.55);
    } else if (t < 2.25) {
      // Suddenly, two police officers board down the cabin aisle
      this.camera.position.set(0.55, 1.48, 3.6);
      this.camera.lookAt(0, 1.25, -10.5);
    } else if (t < 5.05) {
      // Seated player's slow look -> turn away -> startled snap back + pull arms down & sit upright
      this.camera.position.set(-0.18, 1.35, 8.95);
      this.camera.lookAt(-1.55, 1.15, 11.45);
    } else {
      const p = THREE.MathUtils.clamp((t - 5.05) / 0.4, 0, 1);
      this.camera.position.set(
        THREE.MathUtils.lerp(-0.18, 0.55, p),
        THREE.MathUtils.lerp(1.35, 1.68, p),
        THREE.MathUtils.lerp(8.95, 15.1, p),
      );
      this.camera.lookAt(0, 1.32, 2.0);
    }

    if (t >= 5.45) {
      this.activeCinematic = 'none';
      this.camera.fov = 58;
      this.camera.updateProjectionMatrix();
      this.assassin.neckPivot.rotation.set(0, 0, 0);
      this.assassin.headPivot.rotation.set(0, 0, 0);
      this.assassin.limbs.leftArm.lowerPivot.rotation.set(0, 0, 0);
      this.assassin.limbs.rightArm.lowerPivot.rotation.set(0, 0, 0);
      for (const m of officers) {
        m.alertState = 'combat';
        m.lastKnownPlayerPos = this.playerPos.clone();
        m.alertTimer = 30;
        m.attackCooldown = 1.1;
      }
      this.requestPointerLock();
      this.emitSnapshot();
    }
  }

  private updatePlaneCrashWastedCinematic(rawDt: number) {
    this.cinematicTimer += rawDt;
    const t = this.cinematicTimer;

    if (this.planeCabinExplodeGroup) {
      this.planeCabinExplodeGroup.rotation.z = Math.sin(t * 14) * Math.min(0.28, t * 0.18);
      this.planeCabinExplodeGroup.rotation.x = Math.min(0.14, t * 0.08);
    }

    // Floor-mounted camera looking straight UP as severed head + spine flies directly toward lens!
    const camPos = new THREE.Vector3(0, 0.24, 9.5);
    if (this.severedHeadRig) {
      const p = Math.min(1, t / 2.1);
      const ease = p * p;
      this.severedHeadRig.group.position.set(
        THREE.MathUtils.lerp(0.2, 0.0, ease),
        THREE.MathUtils.lerp(2.4, 0.85, ease),
        THREE.MathUtils.lerp(2.5, 9.25, ease),
      );
      this.severedHeadRig.group.rotation.x += rawDt * 6.4;
      this.severedHeadRig.group.rotation.y += rawDt * 4.1;
      this.severedHeadRig.group.rotation.z += rawDt * 3.5;

      this.camera.fov = THREE.MathUtils.lerp(66, 52, p);
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(camPos);
      this.camera.lookAt(this.severedHeadRig.group.position);
    }

    if (t >= 2.15 && !this.planeExploded) {
      this.planeExploded = true;
      this.triggerWasted('plane_explosion');
    }
  }

  private spawnBloodPoolDecal(x: number, y: number, z: number, radius: number) {
    if (this.decals.length >= 96) {
      const oldest = this.decals.shift();
      if (oldest) {
        this.scene.remove(oldest);
        oldest.geometry.dispose();
        (oldest.material as THREE.Material).dispose();
      }
    }
    const geo = new THREE.CircleGeometry(radius, 18);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x5c0606,
      roughness: 0.12,
      metalness: 0.15,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y + 0.025, z);
    this.scene.add(m);
    this.decals.push(m);
  }

  private triggerHighFallCinematic(
    streetImpactY: number,
    impactX: number,
    impactZ: number,
    isCityHighDrop: boolean,
  ) {
    if (this.activeCinematic === 'fall_plunge_wasted' || this.isRagdoll) return;
    this.activeCinematic = 'fall_plunge_wasted';
    this.cinematicTimer = 0;
    this.fallPlungeStreetY = streetImpactY;
    this.fallPlungeImpactX = impactX;
    this.fallPlungeImpactZ = impactZ;
    this.fallPlungeIsCityHighDrop = isCityHighDrop;
    this.fallGoreSpawned = false;
    this.fallEuphoriaPhase2Init = false;
    this.fallCinematicStartPos.set(
      this.playerPos.x,
      isCityHighDrop ? this.playerPos.y + 13.5 : Math.max(this.playerPos.y, -7),
      this.playerPos.z,
    );
    if (this.realismMode === 'new') {
      this.playerKnockdownRagdoll = false;
      this.playerEuphoria = createEuphoriaState({
        worldVel: new THREE.Vector3(
          (impactX - this.fallCinematicStartPos.x) * 0.45,
          -9.5,
          (impactZ - this.fallCinematicStartPos.z) * 0.45,
        ),
        impactSpeed: 9.8,
        hitHeight: 1.4,
        characterYaw: this.playerYaw,
        pelvisY: 0.94,
        recoverIfAlive: false,
        startAirborne: true,
      });
    }
    this.keys.clear();
    this.weaponWheelOpen = false;
    this.appearanceMenuOpen = false;
    this.phoneOpen = false;
    this.supermarketOpen = false;
    this.sound.setSupermarketMusic(false);
    this.sound.playWindPlunge();
    this.assassin.root.visible = true;
    this.emitSnapshot();
  }

  private updateFallPlungeWastedCinematic(rawDt: number) {
    this.cinematicTimer += rawDt;
    const t = this.cinematicTimer;
    const streetY = this.fallPlungeStreetY;
    const impactX = this.fallPlungeImpactX;
    const impactZ = this.fallPlungeImpactZ;

    if (t < 1.65) {
      // Phase 1: Flailing vertical plunge from sky/rooftop while camera chases from above!
      const p = t / 1.65;
      const curY = THREE.MathUtils.lerp(this.fallCinematicStartPos.y, streetY + 14.0, p * p);
      const curX = THREE.MathUtils.lerp(this.fallCinematicStartPos.x, impactX, p);
      const curZ = THREE.MathUtils.lerp(this.fallCinematicStartPos.z, impactZ, p);
      this.playerPos.set(curX, curY, curZ);
      this.assassin.root.position.copy(this.playerPos);

      if (this.realismMode === 'new' && this.playerEuphoria) {
        const tmpPos = this.playerPos.clone();
        stepEuphoriaSimulation(
          this.playerEuphoria,
          rawDt,
          tmpPos,
          this.playerYaw,
          () => curY - 40,
          () => 0,
        );
        this.assassin.root.rotation.set(0, this.playerYaw, 0);
        applyEuphoriaToAssassinRig(this.assassin, this.playerEuphoria);
      } else {
        this.assassin.root.rotation.set(t * 4.5, this.playerYaw + t * 2.8, Math.sin(t * 6) * 0.7);
        this.assassin.limbs.leftArm.pivot.rotation.x = -2.2 + Math.sin(t * 15) * 0.6;
        this.assassin.limbs.rightArm.pivot.rotation.x = -2.2 - Math.sin(t * 15) * 0.6;
        this.assassin.limbs.leftLeg.pivot.rotation.x = Math.sin(t * 14) * 0.55;
        this.assassin.limbs.rightLeg.pivot.rotation.x = -Math.sin(t * 14) * 0.55;
      }

      this.camera.fov = 74;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(curX + 2.4, curY + 4.8, curZ + 3.2);
      this.camera.lookAt(curX, curY - 2.0, curZ);
    } else {
      // Phase 2: Hard cut to Downtown street impact shot — dismembered limbs & blood splatter!
      if (this.realismMode === 'new' && this.playerEuphoria) {
        if (!this.fallEuphoriaPhase2Init) {
          this.fallEuphoriaPhase2Init = true;
          this.playerPos.set(impactX, streetY, impactZ);
          this.playerEuphoria.pelvisY = 1.6;
          this.playerEuphoria.vel.set(1.8, -16.5, -1.2);
          this.playerEuphoria.phase = 'airborne_brace';
        }
        stepEuphoriaSimulation(
          this.playerEuphoria,
          rawDt,
          this.playerPos,
          0.35,
          (x, z, y) => this.getGroundHeightAt(x, z, y),
          (pos, r) => this.resolveCircleCollisionsWithNormal(pos, r),
          (wp, nx, nz, spd) => this.handleEuphoriaWallImpact(wp, nx, nz, spd, true),
        );
        this.assassin.root.position.copy(this.playerPos);
        this.assassin.root.rotation.set(0, 0.35, 0);
        applyEuphoriaToAssassinRig(this.assassin, this.playerEuphoria);
      } else {
        this.playerPos.set(impactX, streetY, impactZ);
        this.assassin.root.position.copy(this.playerPos);
        this.assassin.root.rotation.set(0, 0.35, 0);
        applyRagdollPose(this.assassin, 1.0, 1, false);
      }

      if (!this.fallGoreSpawned) {
        this.fallGoreSpawned = true;
        this.sound.playBodySplatGore();
        this.spawnBurst(new THREE.Vector3(impactX, streetY + 0.35, impactZ), 0x991b1b, 64, 7.2);
        this.spawnBurst(new THREE.Vector3(impactX, streetY + 0.6, impactZ), 0xdc2626, 36, 4.8);
        this.spawnBloodPoolDecal(impactX, streetY, impactZ, 1.85);
        this.spawnBloodPoolDecal(impactX + 1.15, streetY, impactZ - 0.65, 0.95);
        this.spawnBloodPoolDecal(impactX - 0.95, streetY, impactZ + 0.85, 0.78);

        for (const id of ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const) {
          this.assassin.limbs[id].growthRoot.scale.set(0.0001, 0.0001, 0.0001);
          this.spawnSeveredLimbDebris(id);
        }
      }

      this.camera.fov = 52;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(impactX + 3.2, streetY + 1.45, impactZ + 4.2);
      this.camera.lookAt(impactX, streetY + 0.35, impactZ);

      if (t >= 3.0) {
        this.triggerWasted(this.fallPlungeIsCityHighDrop ? 'fall_high' : 'fall');
      }
    }
  }

  private updateOceanDumpCinematic(rawDt: number) {
    this.cinematicTimer += rawDt;
    const t = this.cinematicTimer;
    const npc = this.oceanDumpNpc;
    const shoreZ = this.oceanShoreZ ?? 52;
    if (!npc) {
      this.activeCinematic = 'none';
      return;
    }

    const edgePos = new THREE.Vector3(
      this.oceanDumpStartPos.x,
      this.getGroundHeightAt(this.oceanDumpStartPos.x, shoreZ),
      shoreZ + 0.8,
    );

    if (t < 1.65) {
      const p = Math.min(1, t / 1.65);
      this.playerPos.lerpVectors(this.oceanDumpStartPos, edgePos, p);
      this.playerPos.y = this.getGroundHeightAt(this.playerPos.x, this.playerPos.z);
      this.playerYaw = 0;
      this.assassin.root.position.copy(this.playerPos);
      this.assassin.root.rotation.y = 0;
      this.walkPhase += rawDt * 8;
      const stride = Math.sin(this.walkPhase) * 0.45;
      this.assassin.limbs.leftLeg.pivot.rotation.x = stride;
      this.assassin.limbs.rightLeg.pivot.rotation.x = -stride;
      this.assassin.limbs.leftArm.pivot.rotation.x = -0.95;
      this.assassin.limbs.rightArm.pivot.rotation.x = -0.95;

      npc.position.set(this.playerPos.x, this.playerPos.y, this.playerPos.z + 0.55);
      npc.rig.root.position.copy(npc.position);
      applyNpcRagdollPose(npc.rig, 0.9, 1, -1);
    } else {
      const sinkT = Math.min(1, (t - 1.65) / 1.25);
      if (!this.oceanDumpSplashed) {
        this.oceanDumpSplashed = true;
        this.sound.playWaterSplash();
        this.sound.speak('ocean_dump_line', { force: true });
        this.spawnBurst(new THREE.Vector3(edgePos.x, 0.2, shoreZ + 2.6), 0xbae6fd, 32, 4.8);
      }
      npc.position.set(
        edgePos.x,
        THREE.MathUtils.lerp(0.2, -2.4, sinkT),
        THREE.MathUtils.lerp(shoreZ + 1.2, shoreZ + 3.6, sinkT),
      );
      npc.rig.root.position.copy(npc.position);
      if (t >= 2.95) {
        npc.disposed = true;
        npc.rig.root.visible = false;
        this.activeCinematic = 'none';
        this.oceanDumpNpc = null;
        this.camera.fov = 58;
        this.camera.updateProjectionMatrix();
        this.requestPointerLock();
        this.emitSnapshot();
        return;
      }
    }

    this.camera.fov = 54;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(this.playerPos.x + 3.8, 2.2, this.playerPos.z - 2.6);
    this.camera.lookAt(this.playerPos.x, 0.9, shoreZ + 1.8);
  }

  private updateArrestedTransferCinematic(rawDt: number) {
    this.cinematicTimer += rawDt;
    const t = this.cinematicTimer;

    this.assassin.root.position.copy(this.playerPos);
    this.assassin.limbs.leftArm.pivot.rotation.x = -2.35;
    this.assassin.limbs.rightArm.pivot.rotation.x = -2.35;

    this.camera.fov = 54;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(this.playerPos.x + 3.4, this.playerPos.y + 2.1, this.playerPos.z + 3.4);
    this.camera.lookAt(this.playerPos.x, this.playerPos.y + 1.2, this.playerPos.z);

    if (t >= 1.65 && !this.arrestedTransferDone) {
      this.arrestedTransferDone = true;
      this.activeCinematic = 'none';
      this.camera.fov = 58;
      this.camera.updateProjectionMatrix();
      this.assassin.limbs.leftArm.pivot.rotation.set(0, 0, 0);
      this.assassin.limbs.rightArm.pivot.rotation.set(0, 0, 0);

      if (this.arrestedTargetWanted === 1 && this.holdingCellPos) {
        // 1 Wanted Star: Locked in small Police Holding Cell until bail is paid!
        this.inHoldingCell = true;
        this.wantedLevel = 0;
        this.openHoldingCellDoor(false);
        this.playerPos.copy(this.holdingCellPos);
        this.assassin.root.position.copy(this.playerPos);
        this.sound.playCellBarsSlam();
        this.sound.speak('police_cell_lock', { force: true });
        for (const n of this.npcs) {
          if (n.role === 'police' && n.alertState === 'combat') {
            n.alertState = 'patrol';
          }
        }
      } else {
        // 2+ Wanted Stars: Sent to massive separate Prison map (no bail!)
        this.wantedLevel = 0;
        this.switchMap('prison');
        this.sound.playPrisonBuzzer();
        this.sound.speak('prison_intake', { force: true });
      }
      this.updateCamera(1.0);
      this.requestPointerLock();
      this.emitSnapshot();
    }
  }

  private updateNpcs(dt: number) {
    const anyKilled = this.npcs.some(
      (n) => n.alertState === 'eliminated' && !n.disposed && !n.isDynamicSpawn,
    );
    const isNewMode = this.realismMode === 'new';
    const playerAimingWeapon =
      isNewMode &&
      !this.activeVehicle &&
      this.activeCinematic === 'none' &&
      !this.isRagdoll &&
      (this.equippedWeapon === 'pistol' ||
        this.equippedWeapon === 'shotgun' ||
        this.equippedWeapon === 'kunai');
    if (playerAimingWeapon) {
      this.camera.getWorldDirection(_camDir);
    }
    const movingVehicles = isNewMode
      ? this.vehicles.filter(
          (v) => (v === this.activeVehicle || v.isNpcTraffic) && Math.abs(v.speed) > 2.2,
        )
      : [];

    for (const npc of this.npcs) {
      if (npc.disposed) continue;

      if (npc.alertState === 'eliminated') {
        npc.rig.phoneMesh.visible = false;
        npc.rig.posterMesh.visible = false;
        npc.deathTimer = Math.min(1, npc.deathTimer + dt * 2.2);
        if (isNewMode && npc.euphoria) {
          stepEuphoriaSimulation(
            npc.euphoria,
            dt,
            npc.position,
            npc.yaw,
            (x, z, y) => this.getGroundHeightAt(x, z, y),
            (pos, r) => this.resolveCircleCollisionsWithNormal(pos, r),
            (wp, nx, nz, spd) => this.handleEuphoriaWallImpact(wp, nx, nz, spd, false),
          );
          npc.rig.root.position.copy(npc.position);
          npc.rig.root.rotation.y = npc.yaw;
          applyEuphoriaToNpcRig(npc.rig, npc.euphoria, npc.severedArm);
        } else {
          if (npc.ragdollVel.lengthSq() > 0.01) {
            npc.position.addScaledVector(npc.ragdollVel, dt);
            npc.ragdollVel.multiplyScalar(Math.max(0, 1 - dt * 5.2));
            npc.position.y = this.getGroundHeightAt(npc.position.x, npc.position.z);
            this.resolveCircleCollisions(npc.position, 0.44);
            npc.rig.root.position.copy(npc.position);
          }
          applyNpcRagdollPose(
            npc.rig,
            npc.deathTimer,
            npc.ragdollSeed,
            npc.ragdollFallDir,
          );
        }
        continue;
      }

      npc.muzzleTimer = Math.max(0, npc.muzzleTimer - dt);
      npc.rig.muzzleFlash.visible = npc.muzzleTimer > 0;
      npc.attackCooldown = Math.max(0, npc.attackCooldown - dt);
      npc.speechCooldown -= dt;
      npc.chatCooldown = Math.max(0, (npc.chatCooldown ?? 0) - dt);
      npc.hitFlinchTimer = Math.max(0, (npc.hitFlinchTimer ?? 0) - dt);
      npc.woundGrabTimer = Math.max(0, (npc.woundGrabTimer ?? 0) - dt);

      // NEW MODE: Continuous bleeding, gore spurts, blood drops & delayed bleed-out death
      if (isNewMode && (npc.bleedRate ?? 0) > 0) {
        const bleedRate = npc.bleedRate ?? 0;
        npc.health -= bleedRate * dt;
        npc.bleedAccum = (npc.bleedAccum ?? 0) + dt;
        npc.bleedDecalAccum = (npc.bleedDecalAccum ?? 0) + dt;

        const isHeavyBleed = Boolean(npc.isThroatCollapsed || npc.severedArm);
        const burstInterval = npc.isThroatCollapsed ? 0.1 : npc.severedArm ? 0.14 : 0.34;
        if (npc.bleedAccum >= burstInterval) {
          npc.bleedAccum = 0;
          let burstY = 1.15;
          let burstOffX = 0;
          let burstOffZ = 0;
          if (npc.isThroatCollapsed) {
            burstY = THREE.MathUtils.lerp(1.42, 0.48, npc.throatCollapseProgress ?? 0);
          } else if (npc.severedArm) {
            const sideSign = npc.severedArm === 'left' ? 1 : -1;
            burstY = 1.06;
            burstOffX = Math.cos(npc.yaw) * sideSign * 0.24;
            burstOffZ = -Math.sin(npc.yaw) * sideSign * 0.24;
          } else if (npc.wounds?.leftLeg || npc.wounds?.rightLeg) {
            burstY = 0.62;
          }
          this.spawnBurst(
            new THREE.Vector3(
              npc.position.x + burstOffX,
              npc.position.y + burstY,
              npc.position.z + burstOffZ,
            ),
            0x991b1b,
            isHeavyBleed ? 7 : 3,
            isHeavyBleed ? 2.4 : 1.1,
          );
        }

        const decalInterval = npc.isThroatCollapsed ? 0.48 : npc.severedArm ? 0.55 : 1.25;
        if (npc.bleedDecalAccum >= decalInterval) {
          npc.bleedDecalAccum = 0;
          const groundY = this.getGroundHeightAt(npc.position.x, npc.position.z, npc.position.y);
          this.spawnBloodPoolDecal(
            npc.position.x + (Math.random() - 0.5) * 0.28,
            groundY,
            npc.position.z + (Math.random() - 0.5) * 0.28,
            npc.isThroatCollapsed ? 0.56 : npc.severedArm ? 0.36 : 0.2,
          );
        }

        if (npc.health <= 0) {
          this.eliminateNpc(
            npc,
            Boolean(npc.lastBleedIsStealth),
            npc.lastBleedHitDir ?? undefined,
          );
          continue;
        }
      }

      // NEW MODE: Throat-struck NPC collapses to the ground clutching their throat & bleeding out
      if (isNewMode && npc.isThroatCollapsed) {
        npc.throatCollapseProgress = Math.min(
          1,
          (npc.throatCollapseProgress ?? 0) + dt * 1.4,
        );
        const p = npc.throatCollapseProgress;
        npc.position.y = this.getGroundHeightAt(npc.position.x, npc.position.z, npc.position.y);
        this.resolveCircleCollisions(npc.position, 0.44);
        npc.rig.root.position.copy(npc.position);
        npc.rig.root.rotation.y = npc.yaw;

        const tremor = Math.sin(this.totalTime * 18) * 0.055;
        if (p < 0.45) {
          const q = p / 0.45;
          npc.rig.bodyPivot.position.y = THREE.MathUtils.lerp(0.94, 0.46, q);
          npc.rig.bodyPivot.rotation.set(THREE.MathUtils.lerp(0, 0.25, q), 0, 0);
          npc.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(0, -0.78, q);
          npc.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(0, -0.58, q);
          npc.rig.leftKnee.rotation.x = THREE.MathUtils.lerp(0.1, 1.55, q);
          npc.rig.rightKnee.rotation.x = THREE.MathUtils.lerp(0.1, 1.45, q);
          npc.rig.spinePivot.rotation.set(THREE.MathUtils.lerp(0.05, 0.36, q), 0, 0);
        } else {
          const q = (p - 0.45) / 0.55;
          npc.rig.bodyPivot.position.y = THREE.MathUtils.lerp(0.46, 0.24, q);
          npc.rig.bodyPivot.rotation.set(
            THREE.MathUtils.lerp(0.25, 0.88, q),
            0,
            THREE.MathUtils.lerp(0, 0.28, q),
          );
          npc.rig.leftLeg.rotation.x = -0.78;
          npc.rig.rightLeg.rotation.x = -0.45;
          npc.rig.leftKnee.rotation.x = THREE.MathUtils.lerp(1.55, 0.95, q);
          npc.rig.rightKnee.rotation.x = THREE.MathUtils.lerp(1.45, 0.85, q);
          npc.rig.spinePivot.rotation.set(0.28, 0, tremor * 0.5);
        }
        npc.rig.neckPivot.rotation.set(0, tremor, 0);
        npc.rig.head.rotation.set(-0.34 + tremor, tremor * 1.4, 0.14);
        if (npc.severedArm !== 'left') {
          npc.rig.leftArm.rotation.set(-1.38, 0.34, -0.34);
          npc.rig.leftForearm.rotation.set(-1.76 + tremor, 0, 0.22);
        }
        if (npc.severedArm !== 'right') {
          npc.rig.rightArm.rotation.set(-1.38, -0.34, 0.34);
          npc.rig.rightForearm.rotation.set(-1.76 - tremor, 0, -0.22);
        }
        continue;
      }

      const distToPlayer = npc.position.distanceTo(this.playerPos);
      _v1.subVectors(this.playerPos, npc.position);
      _v1.y = 0;
      const dirToPlayer =
        _v1.lengthSq() > 0.0001
          ? _v1.clone().normalize()
          : new THREE.Vector3(0, 0, 1);
      const npcForward = _v2.set(Math.sin(npc.yaw), 0, Math.cos(npc.yaw));

      const isTalkingToPlayer =
        this.conversationActive && npc.id === this.activeTalkNpcId;

      if (isTalkingToPlayer) {
        const faceYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);
        npc.yaw = this.dampAngle(npc.yaw, faceYaw, 10, dt);
        npc.walkPhase = 0;
        npc.rig.root.position.copy(npc.position);
        npc.rig.root.rotation.y = npc.yaw;
        npc.rig.bodyPivot.rotation.set(0, 0, 0);
        npc.rig.leftLeg.rotation.x = THREE.MathUtils.damp(npc.rig.leftLeg.rotation.x, 0, 12, dt);
        npc.rig.rightLeg.rotation.x = THREE.MathUtils.damp(npc.rig.rightLeg.rotation.x, 0, 12, dt);
        npc.rig.leftArm.rotation.x = THREE.MathUtils.damp(npc.rig.leftArm.rotation.x, -0.25, 12, dt);
        npc.rig.rightArm.rotation.x = THREE.MathUtils.damp(
          npc.rig.rightArm.rotation.x,
          isNewMode ? -0.45 + Math.sin(this.totalTime * 4.2) * 0.2 : 0,
          12,
          dt,
        );
        npc.rig.leftForearm.rotation.x = isNewMode ? -0.35 : 0;
        npc.rig.rightForearm.rotation.x = isNewMode ? -1.05 + Math.sin(this.totalTime * 4.2) * 0.22 : 0;
        npc.rig.leftKnee.rotation.x = 0;
        npc.rig.rightKnee.rotation.x = 0;
        npc.rig.neckPivot.rotation.y = THREE.MathUtils.damp(npc.rig.neckPivot.rotation.y, 0, 10, dt);
        npc.rig.head.rotation.x = isNewMode ? Math.sin(this.totalTime * 4) * 0.06 : 0;
        npc.rig.bodyPivot.position.y = THREE.MathUtils.damp(
          npc.rig.bodyPivot.position.y,
          0.94,
          12,
          dt,
        );
        continue;
      }

      // NEW MODE: Real-time Euphoria Stagger / Brace / Ground Push-Up Recovery
      if (isNewMode && npc.euphoria) {
        const done = stepEuphoriaSimulation(
          npc.euphoria,
          dt,
          npc.position,
          npc.yaw,
          (x, z, y) => this.getGroundHeightAt(x, z, y),
          (pos, r) => this.resolveCircleCollisionsWithNormal(pos, r),
          (wp, nx, nz, spd) => this.handleEuphoriaWallImpact(wp, nx, nz, spd, false),
        );
        npc.rig.root.position.copy(npc.position);
        npc.rig.root.rotation.y = npc.yaw;
        applyEuphoriaToNpcRig(npc.rig, npc.euphoria, npc.severedArm);
        if (done) {
          npc.euphoria = null;
          npc.rig.bodyPivot.position.set(0, 0.94, 0);
          npc.rig.bodyPivot.rotation.set(0, 0, 0);
          npc.rig.spinePivot.rotation.set(0, 0, 0);
          npc.rig.neckPivot.rotation.set(0, 0, 0);
          npc.rig.head.rotation.set(0, 0, 0);
          npc.rig.leftAnkle.rotation.set(0, 0, 0);
          npc.rig.rightAnkle.rotation.set(0, 0, 0);
        }
        continue;
      }

      // NEW MODE: Fallback knockdown recovery
      if (isNewMode && (npc.knockdownTimer ?? 0) > 0) {
        npc.knockdownTimer = Math.max(0, (npc.knockdownTimer ?? 0) - dt);
        const totalKd = 1.85;
        const elapsedKd = Math.max(0, totalKd - npc.knockdownTimer);
        const pKd = THREE.MathUtils.clamp(elapsedKd / totalKd, 0, 1);
        npc.position.y = this.getGroundHeightAt(npc.position.x, npc.position.z, npc.position.y);
        this.resolveCircleCollisions(npc.position, 0.44);
        npc.rig.root.position.copy(npc.position);
        npc.rig.root.rotation.y = npc.yaw;

        if (pKd < 0.34) {
          // Ground sprawl settle
          const q = pKd / 0.34;
          npc.rig.bodyPivot.position.y = THREE.MathUtils.lerp(0.24, 0.22, q);
          npc.rig.bodyPivot.rotation.x = 1.38;
          npc.rig.bodyPivot.rotation.z = 0.28;
          npc.rig.spinePivot.rotation.set(0, -0.18, 0);
          npc.rig.leftArm.rotation.set(-1.35, 0, 0.65);
          npc.rig.rightArm.rotation.set(-1.1, 0, -0.72);
          npc.rig.leftForearm.rotation.x = -0.82;
          npc.rig.rightForearm.rotation.x = -0.92;
          npc.rig.leftLeg.rotation.x = 0.18;
          npc.rig.rightLeg.rotation.x = -0.12;
          npc.rig.leftKnee.rotation.x = 0.58;
          npc.rig.rightKnee.rotation.x = 0.88;
        } else if (pKd < 0.7) {
          // Push-up scramble onto hands & bent knee
          const q = (pKd - 0.34) / 0.36;
          npc.rig.bodyPivot.position.y = THREE.MathUtils.lerp(0.22, 0.58, q);
          npc.rig.bodyPivot.rotation.x = THREE.MathUtils.lerp(1.22, 0.58, q);
          npc.rig.bodyPivot.rotation.z = THREE.MathUtils.lerp(0.28, 0, q);
          npc.rig.spinePivot.rotation.set(0.25 * q, 0, 0);
          npc.rig.leftArm.rotation.set(-0.95, 0, 0.16);
          npc.rig.rightArm.rotation.set(-0.95, 0, -0.16);
          npc.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(-0.45, -0.78, q);
          npc.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(-0.45, -0.78, q);
          npc.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(0.1, -0.88, q);
          npc.rig.rightLeg.rotation.x = 0.22;
          npc.rig.leftKnee.rotation.x = THREE.MathUtils.lerp(0.65, 1.32, q);
          npc.rig.rightKnee.rotation.x = 0.85;
        } else {
          // Rising up onto feet & steadying balance
          const q = (pKd - 0.7) / 0.3;
          npc.rig.bodyPivot.position.y = THREE.MathUtils.lerp(0.58, 0.94, q);
          npc.rig.bodyPivot.rotation.x = THREE.MathUtils.lerp(0.58, 0.05, q);
          npc.rig.bodyPivot.rotation.z = 0;
          npc.rig.spinePivot.rotation.set(THREE.MathUtils.lerp(0.25, 0, q), 0, 0);
          npc.rig.leftArm.rotation.set(THREE.MathUtils.lerp(-0.85, -0.15, q), 0, 0.24 * (1 - q));
          npc.rig.rightArm.rotation.set(THREE.MathUtils.lerp(-0.85, -0.15, q), 0, -0.24 * (1 - q));
          npc.rig.leftForearm.rotation.x = THREE.MathUtils.lerp(-0.78, -0.25, q);
          npc.rig.rightForearm.rotation.x = THREE.MathUtils.lerp(-0.78, -0.25, q);
          npc.rig.leftLeg.rotation.x = THREE.MathUtils.lerp(-0.88, 0, q);
          npc.rig.rightLeg.rotation.x = THREE.MathUtils.lerp(0.22, 0, q);
          npc.rig.leftKnee.rotation.x = THREE.MathUtils.lerp(1.32, 0.08, q);
          npc.rig.rightKnee.rotation.x = THREE.MathUtils.lerp(0.85, 0.08, q);
        }
        npc.rig.head.rotation.x = -0.2;
        if (npc.knockdownTimer <= 0) {
          npc.rig.bodyPivot.rotation.set(0, 0, 0);
        }
        continue;
      } else {
        npc.rig.bodyPivot.rotation.set(0, 0, 0);
      }

      const weatherCfg = WEATHER_CONFIGS[this.weather];
      const sightRange =
        (this.crouchToggled ? 13 : 24) * weatherCfg.sightMult;
      const coneThreshold =
        this.weather === 'fog' ? 0.44 : this.weather === 'sunny' ? 0.28 : 0.35;
      const inCone =
        distToPlayer < sightRange &&
        npcForward.dot(dirToPlayer) > coneThreshold &&
        this.hasLineOfSight(
          _v3.set(npc.position.x, npc.position.y + 1.5, npc.position.z),
          this.playerPos
            .clone()
            .setY(this.playerPos.y + (this.crouchToggled ? 0.9 : 1.5)),
        );

      if (npc.alertState === 'fighting') {
        npc.punchCooldown = Math.max(0, (npc.punchCooldown ?? 0.6) - dt);
        const targetNpc = npc.isPlayerFighter
          ? null
          : this.npcs.find((o) => o.id === npc.fightTargetId && o.alertState !== 'eliminated');
        const targetPos = npc.isPlayerFighter ? this.playerPos : targetNpc?.position;

        if (!targetPos) {
          npc.alertState = 'patrol';
        } else {
          _v1.subVectors(targetPos, npc.position).setY(0);
          const dist = _v1.length();
          if (dist > 0.01) {
            npc.yaw = this.dampAngle(npc.yaw, Math.atan2(_v1.x, _v1.z), 12, dt);
          }
          if (dist > 1.35) {
            _v1.normalize();
            npc.position.addScaledVector(_v1, 3.4 * dt);
            npc.walkPhase += dt * 9;
          } else if ((npc.punchCooldown ?? 0) <= 0) {
            npc.punchCooldown = 0.85 + Math.random() * 0.35;
            npc.fightTimer = 0.42;
            this.sound.playPunchImpact();
            if (isNewMode && targetNpc) {
              targetNpc.hitFlinchTimer = 0.38;
              if (Math.random() < 0.24) {
                const punchDir = _v1.subVectors(targetNpc.position, npc.position).setY(0);
                if (punchDir.lengthSq() > 0.001) punchDir.normalize();
                else punchDir.set(Math.sin(npc.yaw), 0, Math.cos(npc.yaw));
                targetNpc.euphoria = createEuphoriaState({
                  worldVel: new THREE.Vector3(punchDir.x * 4.4, 1.4, punchDir.z * 4.4),
                  impactDir: punchDir,
                  impactSpeed: 4.8,
                  hitHeight: 1.42,
                  characterYaw: targetNpc.yaw,
                  recoverIfAlive: true,
                  startAirborne: true,
                });
              }
            }
            if (npc.isPlayerFighter && !this.activeVehicle && dist < 1.8) {
              const pDir = _v1.subVectors(this.playerPos, npc.position).setY(0);
              if (pDir.lengthSq() > 0.001) pDir.normalize().multiplyScalar(3.6);
              this.onPlayerHit(5, pDir, 1.42);
            }
          }
        }
        npc.fightTimer = Math.max(0, (npc.fightTimer ?? 0) - dt);
        npc.position.y = this.getGroundHeightAt(npc.position.x, npc.position.z);
        this.resolveCircleCollisions(npc.position, 0.42);
        npc.rig.root.position.copy(npc.position);
        npc.rig.root.rotation.y = npc.yaw;

        if (isNewMode) {
          // Video 3 (0:08-0:16) Boxed-Up Guard Stance, Weave, Telegraphed Hook/Cross & Hit Flinch
          const flinch = (npc.hitFlinchTimer ?? 0) > 0;
          const punchP = npc.fightTimer > 0 ? THREE.MathUtils.clamp(1 - npc.fightTimer / 0.42, 0, 1) : 0;
          const weave = Math.sin(this.totalTime * 5.2 + (npc.id.charCodeAt(0) ?? 0));
          const stepS = Math.sin(npc.walkPhase) * 0.32;
          npc.rig.bodyPivot.position.y = 0.89 + Math.abs(weave) * 0.025;
          npc.rig.leftLeg.rotation.x = -0.26 + stepS;
          npc.rig.rightLeg.rotation.x = 0.26 - stepS;
          npc.rig.leftKnee.rotation.x = 0.42 + Math.max(0, -stepS) * 0.55;
          npc.rig.rightKnee.rotation.x = 0.48 + Math.max(0, stepS) * 0.55;

          if (flinch) {
            npc.rig.spinePivot.rotation.set(-0.24, -0.18, weave * 0.08);
            npc.rig.head.rotation.x = -0.44;
            npc.rig.leftArm.rotation.set(-1.32, 0, 0.14);
            npc.rig.rightArm.rotation.set(-1.26, 0, -0.14);
            npc.rig.leftForearm.rotation.x = -1.68;
            npc.rig.rightForearm.rotation.x = -1.62;
          } else if (punchP > 0) {
            let rArmX = -1.08;
            let rArmZ = -0.12;
            let rElbow = -1.68;
            let spineY = 0.24;
            let spineX = 0.16;
            if (punchP < 0.28) {
              const w = punchP / 0.28;
              rArmX = THREE.MathUtils.lerp(-1.08, 0.24, w);
              rArmZ = -0.38 * w;
              rElbow = -1.55;
              spineY = THREE.MathUtils.lerp(0.24, -0.44, w);
            } else if (punchP < 0.62) {
              const w = (punchP - 0.28) / 0.34;
              rArmX = THREE.MathUtils.lerp(0.24, -1.52, w);
              rArmZ = THREE.MathUtils.lerp(-0.38, 0.05, w);
              rElbow = THREE.MathUtils.lerp(-1.55, -0.18, w);
              spineY = THREE.MathUtils.lerp(-0.44, 0.52, w);
              spineX = 0.26 * w;
            } else {
              const w = (punchP - 0.62) / 0.38;
              rArmX = THREE.MathUtils.lerp(-1.52, -1.08, w);
              rElbow = THREE.MathUtils.lerp(-0.18, -1.68, w);
              spineY = THREE.MathUtils.lerp(0.52, 0.24, w);
            }
            npc.rig.spinePivot.rotation.set(spineX, spineY, weave * 0.08);
            npc.rig.head.rotation.x = 0.06;
            npc.rig.rightArm.rotation.set(rArmX, 0, rArmZ);
            npc.rig.rightForearm.rotation.x = rElbow;
            npc.rig.leftArm.rotation.set(-1.14, 0, 0.12);
            npc.rig.leftForearm.rotation.x = -1.72;
          } else {
            // Active boxed-up bobbing guard
            npc.rig.spinePivot.rotation.set(0.16, 0.24, weave * 0.11);
            npc.rig.head.rotation.x = 0.08;
            npc.rig.leftArm.rotation.set(-1.08 + weave * 0.06, 0, 0.12);
            npc.rig.rightArm.rotation.set(-1.12 - weave * 0.06, 0, -0.12);
            npc.rig.leftForearm.rotation.x = -1.72;
            npc.rig.rightForearm.rotation.x = -1.68;
          }
        } else {
          const swing = npc.fightTimer > 0 ? Math.sin((npc.fightTimer / 0.42) * Math.PI) * 1.65 : 0;
          npc.rig.rightArm.rotation.x = -0.95 - swing;
          npc.rig.leftArm.rotation.x = -0.85 + swing * 0.6;
          const s = Math.sin(npc.walkPhase) * 0.42;
          npc.rig.leftLeg.rotation.x = s;
          npc.rig.rightLeg.rotation.x = -s;
          npc.rig.rightForearm.rotation.x = 0;
          npc.rig.leftForearm.rotation.x = 0;
          npc.rig.leftKnee.rotation.x = 0;
          npc.rig.rightKnee.rotation.x = 0;
          npc.rig.spinePivot.rotation.set(0, 0, 0);
          npc.rig.bodyPivot.position.y = 0.94;
        }
        continue;
      }

      if (npc.isPoliceOfficer && this.policeDispatch.active && npc.alertState !== 'combat') {
        npc.position.y = this.getGroundHeightAt(npc.position.x, npc.position.z);
        npc.rig.root.position.copy(npc.position);
        npc.rig.root.rotation.y = npc.yaw;
        const moving = this.policeDispatch.stage === 'halting' || this.policeDispatch.stage === 'escorting';
        const s = moving ? Math.sin(npc.walkPhase) * 0.48 : 0;
        npc.rig.leftLeg.rotation.x = s;
        npc.rig.rightLeg.rotation.x = -s;
        npc.rig.leftArm.rotation.x = -s * 0.35;
        npc.rig.rightArm.rotation.x = this.policeDispatch.stage === 'halting' ? -1.1 : s * 0.35;
        if (isNewMode) {
          npc.rig.leftKnee.rotation.x = moving ? 0.14 + Math.max(0, -s) * 0.9 : 0.08;
          npc.rig.rightKnee.rotation.x = moving ? 0.14 + Math.max(0, s) * 0.9 : 0.08;
          npc.rig.leftForearm.rotation.x = -0.24;
          npc.rig.rightForearm.rotation.x = this.policeDispatch.stage === 'halting' ? -0.35 : -0.24;
        }
        npc.rig.bodyPivot.position.y = 0.94;
        continue;
      }

      if (npc.alertState === 'arrested') {
        npc.position.y = this.getGroundHeightAt(npc.position.x, npc.position.z);
        npc.rig.root.position.copy(npc.position);
        npc.rig.root.rotation.y = npc.yaw;
        npc.rig.leftArm.rotation.x = -2.45;
        npc.rig.rightArm.rotation.x = -2.45;
        const s = this.policeDispatch.stage === 'escorting' ? Math.sin(npc.walkPhase) * 0.38 : 0;
        npc.rig.leftLeg.rotation.x = s;
        npc.rig.rightLeg.rotation.x = -s;
        if (isNewMode) {
          npc.rig.leftForearm.rotation.x = -0.5;
          npc.rig.rightForearm.rotation.x = -0.5;
          npc.rig.leftKnee.rotation.x = Math.max(0, -s) * 0.7;
          npc.rig.rightKnee.rotation.x = Math.max(0, s) * 0.7;
        }
        npc.rig.bodyPivot.position.y = 0.94;
        continue;
      }

      if (npc.isCompanion) {
        npc.punchCooldown = Math.max(0, (npc.punchCooldown ?? 0) - dt);
        const enemy = this.npcs.find(
          (o) =>
            o !== npc &&
            !o.isCompanion &&
            o.alertState !== 'eliminated' &&
            (o.alertState === 'combat' || o.alertState === 'threaten' || o.isPlayerFighter) &&
            o.position.distanceTo(this.playerPos) < 22,
        );
        const goalPos = enemy ? enemy.position : this.playerPos;
        const stopDist = enemy ? 1.45 : 3.2;
        _v1.subVectors(goalPos, npc.position).setY(0);
        const d = _v1.length();
        if (d > stopDist) {
          _v1.normalize();
          npc.position.addScaledVector(_v1, (enemy ? 4.4 : 3.6) * dt);
          npc.yaw = this.dampAngle(npc.yaw, Math.atan2(_v1.x, _v1.z), 10, dt);
          npc.walkPhase += dt * 8.5;
        } else if (enemy) {
          npc.yaw = this.dampAngle(npc.yaw, Math.atan2(_v1.x, _v1.z), 12, dt);
          if ((npc.punchCooldown ?? 0) <= 0) {
            npc.punchCooldown = 0.72;
            npc.fightTimer = 0.35;
            this.sound.playPunchImpact();
            this.damageNpc(enemy, 28, true, _v1.normalize());
          }
        }
        npc.fightTimer = Math.max(0, (npc.fightTimer ?? 0) - dt);
        npc.position.y = this.getGroundHeightAt(npc.position.x, npc.position.z, npc.position.y);
        this.resolveCircleCollisions(npc.position, 0.42);
        npc.rig.root.position.copy(npc.position);
        npc.rig.root.rotation.y = npc.yaw;
        const swing = npc.fightTimer > 0 ? Math.sin((npc.fightTimer / 0.35) * Math.PI) * 1.65 : 0;
        const stepS = d > stopDist ? Math.sin(npc.walkPhase) * 0.48 : 0;
        npc.rig.leftLeg.rotation.x = stepS;
        npc.rig.rightLeg.rotation.x = -stepS;
        npc.rig.rightArm.rotation.x = enemy ? -0.95 - swing : -stepS * 0.4;
        npc.rig.leftArm.rotation.x = enemy ? -0.8 + swing * 0.5 : stepS * 0.4;
        if (isNewMode) {
          npc.rig.leftKnee.rotation.x = d > stopDist ? 0.14 + Math.max(0, -stepS) * 0.9 : 0.08;
          npc.rig.rightKnee.rotation.x = d > stopDist ? 0.14 + Math.max(0, stepS) * 0.9 : 0.08;
          npc.rig.leftForearm.rotation.x = enemy ? -0.95 : -0.25 - Math.max(0, stepS) * 0.4;
          npc.rig.rightForearm.rotation.x = enemy ? -0.85 : -0.25 - Math.max(0, -stepS) * 0.4;
        }
        npc.rig.bodyPivot.position.y = 0.94;
        continue;
      }

      // 1. NEW MODE: Oncoming Vehicle Avoidance AI
      if (isNewMode && movingVehicles.length > 0) {
        let threatCar: DriveableVehicleSpec | null = null;
        let threatSide = 1;
        let threatDist = 16;
        for (const car of movingVehicles) {
          const toNpcX = npc.position.x - car.position.x;
          const toNpcZ = npc.position.z - car.position.z;
          const d = Math.hypot(toNpcX, toNpcZ);
          if (d > 16 || d < 0.2 || Math.abs(npc.position.y - car.position.y) > 2.2) continue;
          const sign = car.speed >= 0 ? 1 : -1;
          const fwdX = Math.sin(car.yaw) * sign;
          const fwdZ = Math.cos(car.yaw) * sign;
          const along = toNpcX * fwdX + toNpcZ * fwdZ;
          if (along < 0.4 || along > threatDist) continue;
          const rightX = Math.cos(car.yaw);
          const rightZ = -Math.sin(car.yaw);
          const lat = toNpcX * rightX + toNpcZ * rightZ;
          if (Math.abs(lat) < 2.85) {
            threatCar = car;
            threatDist = along;
            threatSide = lat >= 0 ? 1 : -1;
          }
        }
        if (threatCar && (npc.dodgeTimer ?? 0) <= 0.15) {
          const wasFresh = (npc.dodgeTimer ?? 0) <= 0;
          npc.dodgeTimer = 0.95;
          npc.dodgeDirX = Math.cos(threatCar.yaw) * threatSide;
          npc.dodgeDirZ = -Math.sin(threatCar.yaw) * threatSide;
          npc.chatPartnerId = null;
          npc.chatTimer = 0;
          const lookCarYaw = Math.atan2(
            threatCar.position.x - npc.position.x,
            threatCar.position.z - npc.position.z,
          );
          let headDiff = lookCarYaw - npc.yaw;
          while (headDiff > Math.PI) headDiff -= Math.PI * 2;
          while (headDiff < -Math.PI) headDiff += Math.PI * 2;
          npc.headYaw = THREE.MathUtils.clamp(headDiff, -0.95, 0.95);
          if (wasFresh && distToPlayer < 24 && npc.speechCooldown <= 0) {
            npc.speechCooldown = 5;
            this.speakNpc(npc, 'npc_dodge_car');
          }
        }
      }

      // 2. NEW MODE: Pointing weapon at NPC causes them to drop what they hold & raise hands in fear
      if (
        playerAimingWeapon &&
        distToPlayer < 13.5 &&
        npc.role !== 'marshal' &&
        npc.role !== 'police' &&
        npc.alertState !== 'combat'
      ) {
        const toNpc = _v3
          .set(npc.position.x - this.camera.position.x, npc.position.y + 1.3 - this.camera.position.y, npc.position.z - this.camera.position.z)
          .normalize();
        if (
          _camDir.dot(toNpc) > 0.91 &&
          this.hasLineOfSight(
            this.playerPos.clone().setY(this.playerPos.y + 1.4),
            npc.position.clone().setY(npc.position.y + 1.4),
          )
        ) {
          const firstFear = npc.alertState !== 'surrender';
          npc.alertState = 'surrender';
          npc.surrenderTimer = 5.5;
          npc.chatPartnerId = null;
          npc.chatTimer = 0;
          if (!npc.hasDroppedProp) {
            npc.hasDroppedProp = true;
            this.dropNpcHeldProps(npc);
          }
          if (firstFear && npc.speechCooldown <= 0) {
            npc.speechCooldown = 4.5;
            this.speakNpc(npc, 'npc_surrender');
          }
        }
      }

      // IMPORTANT: When wantedLevel === 0, NPCs perceive player as a normal citizen,
      // EXCEPT when WANTED posters are up (or kills occurred), staring longer makes them recognize your face & call 911!
      if (this.wantedLevel > 0 && inCone && npc.alertState !== 'surrender') {
        npc.rig.phoneMesh.visible = false;
        npc.rig.posterMesh.visible = false;
        if (
          (npc.role === 'civilian' || npc.role === 'collector' || npc.role === 'poor') &&
          npc.alertState !== 'fleeing'
        ) {
          npc.alertState = 'fleeing';
          npc.alertTimer = 15;
          this.speakNpc(npc, 'civ_panic_2');
        } else if (npc.role === 'clerk') {
          if (npc.storeClerkArchetype === 'threaten') {
            npc.rig.weaponGroup.visible = true;
            if (distToPlayer < 8.5) {
              npc.alertState = 'combat';
            } else if (npc.alertState !== 'combat') {
              npc.alertState = 'threaten';
            }
          } else {
            npc.alertState = distToPlayer < 6 ? 'fleeing' : 'cowering';
          }
        } else if (
          npc.role === 'guard' ||
          npc.role === 'heavy' ||
          npc.role === 'target' ||
          npc.role === 'police' ||
          npc.role === 'marshal' ||
          npc.role === 'inmate'
        ) {
          if (npc.alertState !== 'combat') {
            npc.alertState = 'combat';
            this.speakNpc(
              npc,
              npc.role === 'target' ? 'target_panic' : 'guard_combat_1',
            );
          }
          npc.lastKnownPlayerPos = this.playerPos.clone();
          npc.alertTimer = 10.0;
        }
      } else if (
        this.wantedLevel === 0 &&
        !this.activeVehicle &&
        (this.postersTriggered || anyKilled) &&
        !(npc.isBoutiqueResident && this.wasInsideBoutique) &&
        npc.role !== 'gentleman' &&
        !this.helpedNpcIds.has(npc.id) &&
        npc.alertState !== 'fleeing' &&
        npc.alertState !== 'cowering' &&
        npc.alertState !== 'surrender' &&
        npc.alertState !== 'combat' &&
        npc.alertState !== 'threaten' &&
        !npc.isPoliceOfficer
      ) {
        if (inCone) {
          const proxFactor = THREE.MathUtils.clamp(
            1.35 - distToPlayer / Math.max(8, 18 * weatherCfg.sightMult),
            0.35,
            1.35,
          );
          const disguiseSpeed =
            this.currentOutfit === this.wantedOutfitId ? 0.36 : 0.14;
          const prevSusp = npc.suspicion;
          npc.suspicion = Math.min(
            1,
            npc.suspicion +
              dt * proxFactor * disguiseSpeed * weatherCfg.suspicionMult,
          );

          if (
            npc.suspicion >= 0.35 &&
            (npc.alertState === 'neutral' ||
              npc.alertState === 'patrol' ||
              npc.alertState === 'suspicious')
          ) {
            npc.alertState = 'staring';
            npc.targetPosterId = null;
            npc.rig.posterMesh.visible = false;
          }
          if (
            prevSusp < 0.72 &&
            npc.suspicion >= 0.72 &&
            npc.alertState === 'staring'
          ) {
            this.speakNpc(npc, 'npc_recognize');
          }
          if (npc.suspicion >= 1 && npc.alertState === 'staring') {
            npc.alertState = 'calling_police';
            npc.callTimer = 4.8;
            npc.rig.phoneMesh.visible = true;
            this.sound.playPhoneDial();
            this.speakNpc(npc, 'npc_call_police');
          }
        } else {
          npc.suspicion = Math.max(0, npc.suspicion - dt * 0.22);
          if (npc.alertState === 'staring' && npc.suspicion < 0.2) {
            npc.alertState = 'patrol';
          }
        }
      }

      const ringMat = npc.rig.alertRing.material as THREE.MeshBasicMaterial;
      ringMat.color.setHex(
        npc.alertState === 'combat' ||
          npc.alertState === 'threaten' ||
          npc.alertState === 'calling_police'
          ? 0xef4444
          : npc.alertState === 'staring' || npc.alertState === 'surrender'
            ? 0xf97316
            : npc.alertState === 'fleeing' || npc.alertState === 'cowering'
              ? 0xfbbf24
              : npc.role === 'target'
                ? 0xd97706
                : npc.role === 'civilian' || npc.role === 'clerk'
                  ? 0x38bdf8
                  : 0x64748b,
      );

      let hangingNow = false;
      let shelteredInRain = false;
      let hurryingInRain = false;
      let chattingWithPartner = false;
      const dodgingCarNow = isNewMode && (npc.dodgeTimer ?? 0) > 0;

      // State Machine Execution
      if (dodgingCarNow) {
        npc.dodgeTimer = Math.max(0, (npc.dodgeTimer ?? 0) - dt);
        const dx = npc.dodgeDirX ?? 1;
        const dz = npc.dodgeDirZ ?? 0;
        npc.position.x += dx * 6.8 * dt;
        npc.position.z += dz * 6.8 * dt;
        npc.yaw = this.dampAngle(npc.yaw, Math.atan2(dx, dz), 14, dt);
        npc.walkPhase += dt * 13;
      } else if (npc.alertState === 'surrender') {
        const targetYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);
        npc.yaw = this.dampAngle(npc.yaw, targetYaw, 10, dt);
        npc.surrenderTimer = Math.max(0, (npc.surrenderTimer ?? 0) - dt);
        if (npc.surrenderTimer <= 0 || !isNewMode) {
          npc.alertState =
            npc.role === 'civilian' || npc.role === 'collector' || npc.role === 'poor'
              ? 'fleeing'
              : 'patrol';
        }
      } else if (npc.alertState === 'staring') {
        const targetYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);
        npc.yaw = this.dampAngle(npc.yaw, targetYaw, 8, dt);
      } else if (npc.alertState === 'calling_police') {
        const targetYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);
        npc.yaw = this.dampAngle(npc.yaw, targetYaw, 10, dt);
        npc.callTimer -= dt;
        if (npc.callTimer <= 0) {
          npc.rig.phoneMesh.visible = false;
          this.wantedLevel = Math.min(3, this.wantedLevel + 1);
          npc.alertState =
            npc.role === 'guard' ||
            npc.role === 'heavy' ||
            npc.role === 'target' ||
            npc.role === 'police'
              ? 'combat'
              : 'fleeing';
          npc.lastKnownPlayerPos = this.playerPos.clone();
          npc.alertTimer = 14;
          this.speakNpc(
            npc,
            npc.alertState === 'combat' ? 'guard_combat_2' : 'civ_panic_2',
          );
          for (const other of this.npcs) {
            if (other === npc || other.alertState === 'eliminated') continue;
            if (
              (other.role === 'guard' ||
                other.role === 'heavy' ||
                other.role === 'target') &&
              other.position.distanceTo(npc.position) < 28
            ) {
              other.alertState = 'combat';
              other.lastKnownPlayerPos = this.playerPos.clone();
              other.alertTimer = 14;
            }
          }
        }
      } else if (npc.alertState === 'neutral' || npc.alertState === 'patrol') {
        // Poster-hanging assignment after player leaves Atelier Vex
        const posterSlot = npc.targetPosterId
          ? this.wantedPosters.find((p) => p.id === npc.targetPosterId)
          : undefined;
        if (posterSlot && !posterSlot.posted) {
          _v1.subVectors(posterSlot.hangStandPos, npc.position);
          _v1.y = 0;
          if (_v1.length() > 0.52) {
            _v1.normalize();
            npc.position.addScaledVector(_v1, 2.55 * dt);
            npc.yaw = this.dampAngle(
              npc.yaw,
              Math.atan2(_v1.x, _v1.z),
              8,
              dt,
            );
            npc.walkPhase += dt * 6.0;
          } else {
            hangingNow = true;
            npc.yaw = this.dampAngle(npc.yaw, posterSlot.hangYaw, 10, dt);
            npc.posterHangTimer += dt;
            if (npc.posterHangTimer >= 1.05) {
              posterSlot.posted = true;
              posterSlot.mesh.visible = true;
              this.sound.playPosterSlap();
              if (distToPlayer < 26) {
                this.speakNpc(npc, 'npc_poster_hang');
              }
              npc.posterHangTimer = 0;
              const nextSlot = npc.isPosterWorker
                ? this.wantedPosters.find(
                    (p) =>
                      !p.posted &&
                      !this.npcs.some((o) => o.targetPosterId === p.id),
                  )
                : undefined;
              npc.targetPosterId = nextSlot ? nextSlot.id : null;
              npc.rig.posterMesh.visible = Boolean(nextSlot);
            }
          }
        } else {
          if (npc.targetPosterId) {
            npc.targetPosterId = null;
            npc.rig.posterMesh.visible = false;
          }
          const isOutdoorCiv =
            npc.role === 'civilian' &&
            !npc.isIndoorStore &&
            !npc.isBoutiqueResident;

          // NEW MODE: NPC-to-NPC Street Conversations
          let chatPartner: NpcEntity | undefined;
          if (isNewMode && this.weather !== 'rain' && !npc.isIndoorStore && !npc.isBoutiqueResident) {
            if (npc.chatPartnerId && (npc.chatTimer ?? 0) > 0) {
              chatPartner = this.npcs.find(
                (o) =>
                  o.id === npc.chatPartnerId &&
                  !o.disposed &&
                  o.alertState !== 'eliminated' &&
                  (o.alertState === 'neutral' || o.alertState === 'patrol'),
              );
              if (!chatPartner || npc.position.distanceTo(chatPartner.position) > 4.2) {
                npc.chatPartnerId = null;
                npc.chatTimer = 0;
                chatPartner = undefined;
              }
            } else if ((npc.chatCooldown ?? 0) <= 0 && (npc.chatTimer ?? 0) <= 0) {
              // Pair with an available nearby pedestrian or guard
              const candidate = this.npcs.find(
                (o) =>
                  o !== npc &&
                  !o.disposed &&
                  o.alertState !== 'eliminated' &&
                  (o.alertState === 'neutral' || o.alertState === 'patrol') &&
                  !o.chatPartnerId &&
                  (o.chatCooldown ?? 0) <= 0 &&
                  !o.isIndoorStore &&
                  !o.isBoutiqueResident &&
                  !o.targetPosterId &&
                  npc.position.distanceTo(o.position) < 2.9 &&
                  npc.position.distanceTo(o.position) > 0.75,
              );
              if (candidate) {
                const chatDur = 4.2 + Math.random() * 1.6;
                npc.chatPartnerId = candidate.id;
                npc.chatTimer = chatDur;
                npc.chatCooldown = 14 + Math.random() * 8;
                candidate.chatPartnerId = npc.id;
                candidate.chatTimer = chatDur;
                candidate.chatCooldown = 14 + Math.random() * 8;
                chatPartner = candidate;
                if (distToPlayer < 22 && npc.speechCooldown <= 0) {
                  npc.speechCooldown = 8;
                  this.speakNpc(npc, 'npc_social_1');
                  candidate.speechCooldown = 6;
                }
              } else {
                npc.chatCooldown = 1.6;
              }
            }
          }

          if (chatPartner && (npc.chatTimer ?? 0) > 0) {
            chattingWithPartner = true;
            npc.chatTimer = Math.max(0, (npc.chatTimer ?? 0) - dt);
            const partnerYaw = Math.atan2(
              chatPartner.position.x - npc.position.x,
              chatPartner.position.z - npc.position.z,
            );
            npc.yaw = this.dampAngle(npc.yaw, partnerYaw, 6, dt);
            let hDiff = partnerYaw - npc.yaw;
            while (hDiff > Math.PI) hDiff -= Math.PI * 2;
            while (hDiff < -Math.PI) hDiff += Math.PI * 2;
            npc.headYaw = THREE.MathUtils.clamp(hDiff, -0.75, 0.75);
            npc.headPitch = Math.sin(this.totalTime * 4.5 + (npc.id.charCodeAt(0) ?? 0)) * 0.08;
            if (npc.chatTimer <= 1.9 && npc.chatTimer > 1.75 && distToPlayer < 22 && npc.id > chatPartner.id) {
              this.speakNpc(npc, 'npc_social_2');
            }
            if (npc.chatTimer <= 0) {
              npc.chatPartnerId = null;
            }
          } else if (this.weather === 'rain' && isOutdoorCiv) {
            const shelter = this.getNearestShelterPoint(npc.position);
            if (
              this.isPositionSheltered(npc.position) ||
              npc.position.distanceTo(shelter) < 2.2
            ) {
              shelteredInRain = true;
              // Wait dry under shelter looking toward the street
              const lookOutYaw =
                Math.atan2(-npc.position.x, -npc.position.z) +
                Math.sin(this.totalTime * 0.7 + npc.position.x) * 0.25;
              npc.yaw = this.dampAngle(npc.yaw, lookOutYaw, 4, dt);
            } else {
              hurryingInRain = true;
              _v1.subVectors(shelter, npc.position);
              _v1.y = 0;
              if (_v1.lengthSq() > 0.01) {
                _v1.normalize();
                const prevX = npc.position.x;
                const prevZ = npc.position.z;
                npc.position.addScaledVector(_v1, 3.05 * dt);
                this.resolveCircleCollisions(npc.position, 0.42);
                const movedDist = Math.hypot(
                  npc.position.x - prevX,
                  npc.position.z - prevZ,
                );
                if (movedDist < 0.35 * dt) {
                  // Duck against storefront awning if direct doorway path is blocked
                  shelteredInRain = true;
                  hurryingInRain = false;
                } else {
                  const targetYaw = Math.atan2(_v1.x, _v1.z);
                  npc.yaw = this.dampAngle(npc.yaw, targetYaw, 8, dt);
                  npc.walkPhase += dt * 7.8;
                }
              }
            }
          } else {
            const wp = npc.waypoints[npc.waypointIndex];
            _v1.subVectors(wp, npc.position);
            _v1.y = 0;
            if (_v1.length() < 0.85) {
              npc.waypointIndex = (npc.waypointIndex + 1) % npc.waypoints.length;
            } else {
              _v1.normalize();
              const patrolSpeed = 1.85 * weatherCfg.patrolSpeedMult;
              npc.position.addScaledVector(_v1, patrolSpeed * dt);
              const fogScan =
                this.weather === 'fog' &&
                (npc.role === 'guard' || npc.role === 'heavy')
                  ? Math.sin(this.totalTime * 1.4 + npc.position.x * 0.2) * 0.38
                  : 0;
              const targetYaw = Math.atan2(_v1.x, _v1.z) + fogScan;
              npc.yaw = this.dampAngle(npc.yaw, targetYaw, 6, dt);
              npc.walkPhase += dt * 4.6 * weatherCfg.patrolSpeedMult;
            }
          }

          if (!chattingWithPartner && npc.speechCooldown <= 0) {
            npc.speechCooldown = 9 + Math.random() * 11;
            if (npc.role === 'civilian') {
              const line =
                this.weather === 'rain'
                  ? 'civ_weather_rain'
                  : this.weather === 'sunny'
                    ? Math.random() > 0.45
                      ? 'civ_weather_sunny'
                      : 'civ_chat_2'
                    : Math.random() > 0.5
                      ? 'civ_chat_1'
                      : 'civ_chat_2';
              this.speakNpc(npc, line);
            } else if (npc.role === 'clerk') {
              this.speakNpc(npc, 'clerk_greet');
            } else if (npc.role === 'target') {
              const line =
                npc.id === 'target_1'
                  ? 'target_patrol'
                  : npc.id === 'target_2'
                    ? 'target_broker'
                    : 'target_captain';
              this.speakNpc(npc, line);
            } else {
              const line =
                this.weather === 'fog'
                  ? Math.random() > 0.4
                    ? 'guard_weather_fog'
                    : 'guard_patrol_1'
                  : this.weather === 'sunny'
                    ? Math.random() > 0.45
                      ? 'guard_weather_sunny'
                      : 'guard_patrol_1'
                    : this.weather === 'rain'
                      ? 'guard_patrol_2'
                      : 'guard_patrol_3';
              this.speakNpc(npc, line);
            }
          }
        }
      } else if (npc.alertState === 'fleeing') {
        const injurySpeedMult =
          isNewMode && (npc.wounds?.leftLeg || npc.wounds?.rightLeg)
            ? 0.48
            : isNewMode && npc.severedArm
              ? 0.62
              : 1.0;

        if (isNewMode && npc.witnessPhase === 'shock_stop') {
          npc.witnessPhaseTimer = Math.max(0, (npc.witnessPhaseTimer ?? 0) - dt);
          const focus = npc.witnessFocusPos ?? this.playerPos;
          const lookYaw = Math.atan2(
            focus.x - npc.position.x,
            focus.z - npc.position.z,
          );
          let diff = lookYaw - npc.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          if (Math.abs(diff) > 0.85) {
            npc.yaw = this.dampAngle(npc.yaw, lookYaw, 7, dt);
            diff = lookYaw - npc.yaw;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
          }
          npc.headYaw = THREE.MathUtils.clamp(diff, -0.95, 0.95);
          if (npc.witnessPhaseTimer <= 0) {
            npc.witnessPhase = 'brisk_walk';
            npc.witnessPhaseTimer = 1.15;
          }
        } else if (isNewMode && npc.witnessPhase === 'brisk_walk') {
          npc.witnessPhaseTimer = Math.max(0, (npc.witnessPhaseTimer ?? 0) - dt);
          _v1.subVectors(npc.position, this.playerPos);
          _v1.y = 0;
          if (_v1.lengthSq() > 0.01) {
            _v1.normalize();
            npc.position.addScaledVector(_v1, 3.45 * injurySpeedMult * dt);
            npc.yaw = this.dampAngle(
              npc.yaw,
              Math.atan2(_v1.x, _v1.z),
              9,
              dt,
            );
            npc.walkPhase += dt * 7.6 * injurySpeedMult;
          }
          if (npc.witnessPhaseTimer <= 0) {
            npc.witnessPhase = 'sprint';
          }
        } else {
          // Run directly away from the player!
          _v1.subVectors(npc.position, this.playerPos);
          _v1.y = 0;
          if (_v1.lengthSq() > 0.01) {
            _v1.normalize();
            const fleeSpeed = (isNewMode ? 6.2 : 5.8) * injurySpeedMult;
            npc.position.addScaledVector(_v1, fleeSpeed * dt);
            npc.yaw = this.dampAngle(
              npc.yaw,
              Math.atan2(_v1.x, _v1.z),
              10,
              dt,
            );
            npc.walkPhase += dt * 11 * injurySpeedMult;
          }
        }
        if (npc.speechCooldown <= 0 && distToPlayer < 26) {
          npc.speechCooldown = 5 + Math.random() * 6;
          this.speakNpc(
            npc,
            npc.role === 'clerk'
              ? 'clerk_beg'
              : Math.random() > 0.5
                ? 'civ_panic_1'
                : 'civ_panic_2',
          );
        }
      } else if (npc.alertState === 'cowering') {
        const targetYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);
        npc.yaw = this.dampAngle(npc.yaw, targetYaw, 8, dt);
        if (npc.speechCooldown <= 0 && distToPlayer < 16) {
          npc.speechCooldown = 6;
          this.speakNpc(npc, 'clerk_beg');
        }
      } else if (npc.alertState === 'threaten') {
        const targetYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);
        npc.yaw = this.dampAngle(npc.yaw, targetYaw, 10, dt);
        if (distToPlayer < 7.5 && inCone) {
          npc.alertState = 'combat';
        }
      } else if (npc.alertState === 'suspicious') {
        npc.alertTimer -= dt;
        if (npc.lastKnownPlayerPos) {
          _v1.subVectors(npc.lastKnownPlayerPos, npc.position);
          _v1.y = 0;
          if (_v1.length() > 1.2) {
            _v1.normalize();
            npc.position.addScaledVector(_v1, 2.7 * dt);
            npc.yaw = this.dampAngle(
              npc.yaw,
              Math.atan2(_v1.x, _v1.z),
              8,
              dt,
            );
            npc.walkPhase += dt * 6.8;
          }
        }
        if (npc.alertTimer <= 0) {
          npc.alertState = 'patrol';
        }
      } else if (npc.alertState === 'combat') {
        npc.alertTimer -= dt;
        const targetYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);
        npc.yaw = this.dampAngle(npc.yaw, targetYaw, 10, dt);

        if ((distToPlayer > 7.5 || !inCone) && npc.role !== 'clerk') {
          if (npc.lastKnownPlayerPos) {
            _v1.subVectors(npc.lastKnownPlayerPos, npc.position);
            _v1.y = 0;
            if (_v1.length() > 1.5) {
              _v1.normalize();
              npc.position.addScaledVector(_v1, 3.8 * dt);
              npc.walkPhase += dt * 8.5;
            }
          }
        }

        if (inCone && npc.attackCooldown <= 0 && npc.severedArm !== 'right') {
          if (npc.role === 'heavy' && distToPlayer < 2.5 && !this.activeVehicle) {
            npc.attackCooldown = 1.3;
            this.onPlayerHit(24);
          } else {
            npc.attackCooldown = npc.role === 'heavy' ? 1.15 : 1.45;
            npc.muzzleTimer = 0.08;
            this.sound.playGunshot(distToPlayer);

            const origin = npc.position
              .clone()
              .add(new THREE.Vector3(0, 1.42, 0));
            const aim = this.playerPos
              .clone()
              .add(new THREE.Vector3(0, this.crouchToggled ? 0.75 : 1.25, 0))
              .sub(origin)
              .normalize();
            aim.x += (Math.random() - 0.5) * 0.07;
            aim.y += (Math.random() - 0.5) * 0.04;
            aim.normalize();

            const bMesh = new THREE.Mesh(this.bulletGeo, this.bulletMat);
            bMesh.position.copy(origin);
            this.scene.add(bMesh);
            this.projectiles.push({
              mesh: bMesh,
              position: origin,
              velocity: aim.multiplyScalar(29),
              fromPlayer: false,
              isSilent: false,
              damage: npc.role === 'heavy' ? 20 : 14,
              life: 2.0,
            });
          }
        }
      }

      npc.position.y = this.getGroundHeightAt(npc.position.x, npc.position.z, npc.position.y);
      this.resolveCircleCollisions(npc.position, 0.42);
      npc.rig.root.position.copy(npc.position);
      npc.rig.root.rotation.y = npc.yaw;

      const celTime = this.poorCelebrateTimer.get(npc.id) ?? 0;
      if (celTime > 0) {
        this.poorCelebrateTimer.set(npc.id, Math.max(0, celTime - dt));
        npc.rig.leftLeg.rotation.x = 0;
        npc.rig.rightLeg.rotation.x = 0;
        npc.rig.leftArm.rotation.x = -2.1 + Math.sin(this.totalTime * 11) * 0.25;
        npc.rig.rightArm.rotation.x = -2.1 - Math.sin(this.totalTime * 11) * 0.25;
        npc.rig.bodyPivot.position.y = 0.94 + Math.abs(Math.sin(this.totalTime * 9)) * 0.06;
        if (isNewMode) {
          npc.rig.leftForearm.rotation.x = -0.55;
          npc.rig.rightForearm.rotation.x = -0.55;
        }
        continue;
      }

      // Pose arms, forearms/elbows, legs, knees, spine & head based on state & realismMode
      const witnessStopped = isNewMode && npc.alertState === 'fleeing' && npc.witnessPhase === 'shock_stop';
      const witnessBrisk = isNewMode && npc.alertState === 'fleeing' && npc.witnessPhase === 'brisk_walk';
      const isMoving =
        dodgingCarNow ||
        (!hangingNow &&
          !shelteredInRain &&
          !chattingWithPartner &&
          (npc.alertState === 'neutral' || npc.alertState === 'patrol')) ||
        (npc.alertState === 'fleeing' && !witnessStopped) ||
        npc.alertState === 'suspicious' ||
        npc.alertState === 'combat';
      const isFastMove =
        dodgingCarNow || (npc.alertState === 'fleeing' && !witnessStopped && !witnessBrisk);
      const legStrideScale = isFastMove ? 0.78 : 0.55;
      const s = isMoving ? Math.sin(npc.walkPhase) * legStrideScale : 0;
      const sc = isMoving ? Math.cos(npc.walkPhase) : 0;
      const hasLegWound = Boolean(isNewMode && (npc.wounds?.leftLeg || npc.wounds?.rightLeg));
      npc.rig.leftLeg.rotation.x =
        isNewMode && npc.wounds?.leftLeg ? s * 0.55 : s;
      npc.rig.rightLeg.rotation.x =
        isNewMode && npc.wounds?.rightLeg ? -s * 0.55 : -s;

      if (isNewMode) {
        const flinchingNpc = (npc.hitFlinchTimer ?? 0) > 0;
        const grabbingWound =
          ((npc.woundGrabTimer ?? 0) > 0 && Boolean(npc.activeGrabZone)) ||
          Boolean(npc.severedArm);
        const grabZone = npc.severedArm
          ? npc.severedArm === 'left'
            ? 'leftArm'
            : 'rightArm'
          : npc.activeGrabZone;

        // Articulated knees & heel-to-toe ankles
        const leftKneeAngle =
          npc.alertState === 'cowering'
            ? 0.92
            : npc.alertState === 'surrender'
              ? 0.24
              : isMoving
                ? (isFastMove ? 0.2 : 0.12) +
                  Math.max(0, sc) * (isFastMove ? 1.05 : 0.68) +
                  Math.max(0, -s) * 0.38
                : chattingWithPartner
                  ? 0.14
                  : 0.06;
        const rightKneeAngle =
          npc.alertState === 'cowering'
            ? 0.92
            : npc.alertState === 'surrender'
              ? 0.24
              : isMoving
                ? (isFastMove ? 0.2 : 0.12) +
                  Math.max(0, -sc) * (isFastMove ? 1.05 : 0.68) +
                  Math.max(0, s) * 0.38
                : 0.06;
        npc.rig.leftKnee.rotation.x = THREE.MathUtils.damp(npc.rig.leftKnee.rotation.x, leftKneeAngle, 15, dt);
        npc.rig.rightKnee.rotation.x = THREE.MathUtils.damp(npc.rig.rightKnee.rotation.x, rightKneeAngle, 15, dt);
        npc.rig.leftAnkle.rotation.x = isMoving
          ? THREE.MathUtils.clamp(Math.max(0, -s) * 0.34 - Math.max(0, s) * 0.24, -0.28, 0.36)
          : 0;
        npc.rig.rightAnkle.rotation.x = isMoving
          ? THREE.MathUtils.clamp(Math.max(0, s) * 0.34 - Math.max(0, -s) * 0.24, -0.28, 0.36)
          : 0;

        // Spine & pelvic twist / flinch / pain hunch
        const targetSpineY = chattingWithPartner ? 0.16 : isMoving ? s * 0.18 : 0.04;
        const targetSpineX =
          grabbingWound && (grabZone === 'leftLeg' || grabZone === 'rightLeg')
            ? 0.42
            : grabbingWound
              ? 0.26
              : flinchingNpc
                ? -0.24
                : isFastMove
                  ? 0.24
                  : witnessBrisk
                    ? 0.12
                    : 0.04;
        const targetSpineZ =
          npc.severedArm === 'left'
            ? 0.14
            : npc.severedArm === 'right'
              ? -0.14
              : isMoving
                ? -s * 0.045
                : 0;
        npc.rig.spinePivot.rotation.y = THREE.MathUtils.damp(npc.rig.spinePivot.rotation.y, targetSpineY, 10, dt);
        npc.rig.spinePivot.rotation.x = THREE.MathUtils.damp(npc.rig.spinePivot.rotation.x, targetSpineX, 12, dt);
        npc.rig.spinePivot.rotation.z = THREE.MathUtils.damp(npc.rig.spinePivot.rotation.z, targetSpineZ, 10, dt);

        // Head turning (witness shock turn / oncoming car / weapon / conversation / passing pedestrians)
        let targetHeadYaw = 0;
        let targetHeadPitch = 0;
        if (witnessStopped) {
          targetHeadYaw = npc.headYaw ?? 0;
          targetHeadPitch = -0.14;
        } else if (witnessBrisk && (npc.witnessPhaseTimer ?? 0) > 0.65) {
          targetHeadYaw = 0.72;
          targetHeadPitch = -0.06;
        } else if (grabbingWound) {
          targetHeadYaw = grabZone === 'leftArm' ? 0.38 : grabZone === 'rightArm' ? -0.38 : 0.12;
          targetHeadPitch = 0.22;
        } else if (flinchingNpc) {
          targetHeadYaw = 0.25;
          targetHeadPitch = -0.38;
        } else if (dodgingCarNow) {
          targetHeadYaw = npc.headYaw ?? 0;
          targetHeadPitch = -0.14;
        } else if (npc.alertState === 'surrender') {
          targetHeadYaw = Math.sin(this.totalTime * 6.5) * 0.22;
          targetHeadPitch = -0.12;
        } else if (chattingWithPartner) {
          targetHeadYaw = npc.headYaw ?? 0;
          targetHeadPitch = npc.headPitch ?? 0;
        } else if (distToPlayer < 8.0 && (npc.alertState === 'patrol' || npc.alertState === 'neutral')) {
          const lookYaw = Math.atan2(dirToPlayer.x, dirToPlayer.z);
          let diff = lookYaw - npc.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          if (Math.abs(diff) < 1.18) {
            targetHeadYaw = diff * 0.85;
          }
        } else if (isMoving) {
          targetHeadYaw = Math.sin(this.totalTime * 0.85 + (npc.position.x + npc.position.z) * 0.15) * 0.28;
        }
        npc.rig.neckPivot.rotation.y = THREE.MathUtils.damp(
          npc.rig.neckPivot.rotation.y,
          targetHeadYaw,
          witnessStopped ? 16 : 7,
          dt,
        );
        npc.rig.head.rotation.x = THREE.MathUtils.damp(npc.rig.head.rotation.x, targetHeadPitch, 8, dt);

        // Articulated forearms / elbows & expressive wrists (including wound-grabbing)
        const talkSeed = npc.id.charCodeAt(0) ?? 0;
        const chatWave = chattingWithPartner ? Math.sin(this.totalTime * 3.8 + talkSeed) : 0;
        const talkerTurn = talkSeed % 2 === 0;
        npc.rig.leftForearm.rotation.x =
          grabbingWound
            ? grabZone === 'neck'
              ? -1.75
              : grabZone === 'torso'
                ? -1.45
                : grabZone === 'rightArm'
                  ? -1.48
                  : grabZone === 'leftLeg' || grabZone === 'rightLeg'
                    ? -0.78
                    : -0.95
            : witnessStopped
              ? -1.12
              : flinchingNpc
                ? -1.55
                : npc.alertState === 'calling_police'
                  ? -1.25
                  : npc.alertState === 'surrender'
                    ? -0.58 + Math.sin(this.totalTime * 9) * 0.08
                    : hurryingInRain
                      ? -1.24
                      : chattingWithPartner
                        ? talkerTurn
                          ? -1.12 + chatWave * 0.34
                          : -0.34
                        : isFastMove
                          ? -1.35 - Math.max(0, s) * 0.25
                          : witnessBrisk
                            ? -0.68 - Math.max(0, s) * 0.32
                            : isMoving
                              ? -0.34 - Math.max(0, s) * 0.45
                              : -0.22;
        npc.rig.rightForearm.rotation.x =
          grabbingWound
            ? grabZone === 'neck'
              ? -1.75
              : grabZone === 'torso'
                ? -1.45
                : grabZone === 'leftArm'
                  ? -1.48
                  : grabZone === 'leftLeg' || grabZone === 'rightLeg'
                    ? -0.78
                    : -0.95
            : witnessStopped
              ? -1.04
              : flinchingNpc
                ? -1.5
                : npc.alertState === 'surrender'
                  ? -0.58 - Math.sin(this.totalTime * 9) * 0.08
                  : hangingNow
                    ? -0.55
                    : npc.alertState === 'combat' || npc.alertState === 'threaten'
                      ? -0.35
                      : chattingWithPartner
                        ? !talkerTurn
                          ? -1.16 - chatWave * 0.34
                          : -0.32
                        : isFastMove
                          ? -1.35 - Math.max(0, -s) * 0.25
                          : witnessBrisk
                            ? -0.68 - Math.max(0, -s) * 0.32
                            : isMoving
                              ? -0.34 - Math.max(0, -s) * 0.45
                              : -0.22;
        npc.rig.leftWrist.rotation.z = chattingWithPartner && talkerTurn ? chatWave * 0.42 : 0;
        npc.rig.rightWrist.rotation.z = chattingWithPartner && !talkerTurn ? -chatWave * 0.42 : 0;
      } else {
        // Classic Old mode: knees & extra head/spine joints frozen
        npc.rig.leftKnee.rotation.set(0, 0, 0);
        npc.rig.rightKnee.rotation.set(0, 0, 0);
        npc.rig.leftAnkle.rotation.set(0, 0, 0);
        npc.rig.rightAnkle.rotation.set(0, 0, 0);
        npc.rig.spinePivot.rotation.set(0, 0, 0);
        npc.rig.neckPivot.rotation.set(0, 0, 0);
        npc.rig.head.rotation.set(0, 0, 0);
        npc.rig.leftWrist.rotation.set(0, 0, 0);
        npc.rig.rightWrist.rotation.set(0, 0, 0);
        npc.rig.leftForearm.rotation.x =
          npc.alertState === 'calling_police'
            ? -1.1
            : hurryingInRain
              ? -1.18
              : 0;
        npc.rig.rightForearm.rotation.x = hangingNow ? -0.45 : 0;
      }

      const walkCogBounce =
        isNewMode && isMoving
          ? Math.cos(npc.walkPhase * 2) * (isFastMove ? 0.042 : 0.022) -
            (hasLegWound ? Math.abs(Math.min(0, s)) * 0.09 : 0)
          : 0;

      const grabbingWoundPose =
        isNewMode &&
        (((npc.woundGrabTimer ?? 0) > 0 && Boolean(npc.activeGrabZone)) ||
          Boolean(npc.severedArm));
      const activeZone = npc.severedArm
        ? npc.severedArm === 'left'
          ? 'leftArm'
          : 'rightArm'
        : npc.activeGrabZone;

      if (grabbingWoundPose && activeZone) {
        const shiver = Math.sin(this.totalTime * 14) * 0.05;
        if (activeZone === 'leftArm') {
          // Left arm wounded/severed: right arm reaches across chest to clutch left arm!
          npc.rig.leftArm.rotation.set(-0.48 + shiver, 0, -0.18);
          npc.rig.rightArm.rotation.set(-0.9 + shiver, 0.52, 0.36);
          npc.rig.bodyPivot.position.y = 0.91 + walkCogBounce;
        } else if (activeZone === 'rightArm') {
          // Right arm wounded/severed: left arm reaches across chest to clutch right arm!
          npc.rig.rightArm.rotation.set(-0.48 - shiver, 0, 0.18);
          npc.rig.leftArm.rotation.set(-0.9 - shiver, -0.52, -0.36);
          npc.rig.bodyPivot.position.y = 0.91 + walkCogBounce;
        } else if (activeZone === 'neck') {
          npc.rig.leftArm.rotation.set(-1.35 + shiver, 0.32, -0.32);
          npc.rig.rightArm.rotation.set(-1.35 - shiver, -0.32, 0.32);
          npc.rig.bodyPivot.position.y = 0.89 + walkCogBounce;
        } else if (activeZone === 'torso') {
          // Clutching chest / stomach where shot or slashed
          npc.rig.leftArm.rotation.set(-0.82 + shiver, -0.42, -0.28);
          npc.rig.rightArm.rotation.set(-0.78 - shiver, 0.42, 0.28);
          npc.rig.bodyPivot.position.y = 0.9 + walkCogBounce;
        } else if (activeZone === 'leftLeg') {
          npc.rig.leftArm.rotation.set(-0.78, 0, -0.08);
          npc.rig.rightArm.rotation.set(-0.42, 0, 0.12);
          npc.rig.bodyPivot.position.y = 0.84 + walkCogBounce;
        } else if (activeZone === 'rightLeg') {
          npc.rig.rightArm.rotation.set(-0.78, 0, 0.08);
          npc.rig.leftArm.rotation.set(-0.42, 0, -0.12);
          npc.rig.bodyPivot.position.y = 0.84 + walkCogBounce;
        } else {
          npc.rig.leftArm.rotation.set(-0.85, -0.35, -0.2);
          npc.rig.rightArm.rotation.set(-0.85, 0.35, 0.2);
          npc.rig.bodyPivot.position.y = 0.9 + walkCogBounce;
        }
      } else if (isNewMode && (npc.hitFlinchTimer ?? 0) > 0) {
        npc.rig.leftArm.rotation.x = -1.25;
        npc.rig.rightArm.rotation.x = -1.18;
        npc.rig.leftArm.rotation.z = 0.14;
        npc.rig.rightArm.rotation.z = -0.14;
        npc.rig.bodyPivot.position.y = 0.91;
      } else if (npc.alertState === 'surrender') {
        npc.rig.leftArm.rotation.x = -2.75;
        npc.rig.rightArm.rotation.x = -2.75;
        npc.rig.leftArm.rotation.z = 0.25;
        npc.rig.rightArm.rotation.z = -0.25;
        npc.rig.bodyPivot.position.y = 0.91;
      } else if (dodgingCarNow) {
        npc.rig.leftArm.rotation.x = -1.55 + s * 0.55;
        npc.rig.rightArm.rotation.x = -1.55 - s * 0.55;
        npc.rig.leftArm.rotation.z = 0.08;
        npc.rig.rightArm.rotation.z = -0.08;
        npc.rig.bodyPivot.position.y = 0.9 + walkCogBounce;
      } else if (chattingWithPartner) {
        const talkSeed = npc.id.charCodeAt(0) ?? 0;
        const g = Math.sin(this.totalTime * 3.8 + talkSeed) * 0.24;
        const talkerTurn = talkSeed % 2 === 0;
        npc.rig.leftArm.rotation.x = talkerTurn ? -0.68 + g : -0.14;
        npc.rig.rightArm.rotation.x = !talkerTurn ? -0.72 - g : -0.14;
        npc.rig.leftArm.rotation.z = talkerTurn ? 0.16 : 0.05;
        npc.rig.rightArm.rotation.z = !talkerTurn ? -0.16 : -0.05;
        npc.rig.bodyPivot.position.y = 0.94;
      } else if (npc.alertState === 'cowering') {
        npc.rig.leftArm.rotation.x = -2.35;
        npc.rig.rightArm.rotation.x = -2.35;
        npc.rig.leftArm.rotation.z = 0;
        npc.rig.rightArm.rotation.z = 0;
        npc.rig.bodyPivot.position.y = 0.78;
      } else if (npc.alertState === 'fleeing') {
        if (witnessStopped) {
          npc.rig.leftArm.rotation.set(-0.55, 0, 0.22);
          npc.rig.rightArm.rotation.set(-0.52, 0, -0.22);
          npc.rig.bodyPivot.position.y = 0.94;
        } else if (witnessBrisk) {
          npc.rig.leftArm.rotation.set(-s * 0.65, 0, 0.06);
          npc.rig.rightArm.rotation.set(s * 0.65, 0, -0.06);
          npc.rig.bodyPivot.position.y = 0.94 + walkCogBounce;
        } else {
          npc.rig.leftArm.rotation.set(isNewMode ? -s * 0.82 : -1.7 + s * 0.6, 0, isNewMode ? 0.08 : 0);
          npc.rig.rightArm.rotation.set(isNewMode ? s * 0.82 : -1.7 - s * 0.6, 0, isNewMode ? -0.08 : 0);
          npc.rig.bodyPivot.position.y = 0.94 + walkCogBounce;
        }
      } else if (npc.alertState === 'calling_police') {
        npc.rig.leftArm.rotation.x = -1.75;
        npc.rig.rightArm.rotation.x = 0.12;
        npc.rig.leftArm.rotation.z = 0;
        npc.rig.rightArm.rotation.z = 0;
        npc.rig.bodyPivot.position.y = 0.94;
      } else if (npc.alertState === 'staring') {
        npc.rig.leftArm.rotation.x = -0.25;
        npc.rig.rightArm.rotation.x = -0.18;
        npc.rig.leftArm.rotation.z = 0;
        npc.rig.rightArm.rotation.z = 0;
        npc.rig.bodyPivot.position.y = 0.94;
      } else if (hangingNow) {
        npc.rig.rightArm.rotation.x = -1.45;
        npc.rig.leftArm.rotation.x = -0.35;
        npc.rig.leftArm.rotation.z = 0;
        npc.rig.rightArm.rotation.z = 0;
        npc.rig.bodyPivot.position.y = 0.94;
      } else if (
        npc.alertState === 'combat' ||
        npc.alertState === 'threaten'
      ) {
        npc.rig.rightArm.rotation.x = -Math.PI * 0.48;
        npc.rig.leftArm.rotation.x = s * 0.4;
        npc.rig.leftArm.rotation.z = 0;
        npc.rig.rightArm.rotation.z = 0;
        npc.rig.bodyPivot.position.y = 0.94 + walkCogBounce;
      } else if (hurryingInRain) {
        // Shield head from heavy rain while hurrying for shelter
        npc.rig.leftArm.rotation.x = -1.65;
        npc.rig.rightArm.rotation.x = -s * 0.5;
        npc.rig.leftArm.rotation.z = 0;
        npc.rig.rightArm.rotation.z = 0;
        npc.rig.bodyPivot.position.y = 0.91 + walkCogBounce;
      } else {
        npc.rig.rightArm.rotation.set(-s * 0.45, 0, isNewMode ? -0.06 : 0);
        npc.rig.leftArm.rotation.set(s * 0.45, 0, isNewMode ? 0.06 : 0);
        npc.rig.bodyPivot.position.y =
          (this.weather === 'rain' && !shelteredInRain ? 0.91 : 0.94) + walkCogBounce;
      }
    }
  }

  private dampAngle(current: number, target: number, lambda: number, dt: number) {
    let diff = target - current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * (1 - Math.exp(-lambda * dt));
  }

  private updateCamera(dt: number) {
    const presetDist = this.activeVehicle
      ? 6.4
      : this.cameraPreset === 'regen'
        ? 2.4
        : this.cameraPreset === 'wide'
          ? 6.6
          : 4.25;
    const presetShoulder = this.activeVehicle
      ? 0
      : this.cameraPreset === 'regen'
        ? 0.3
        : this.cameraPreset === 'wide'
          ? 0.35
          : 0.72;
    const presetHeight = this.activeVehicle
      ? 2.15
      : this.cameraPreset === 'regen'
        ? 1.28
        : this.cameraPreset === 'wide'
          ? 2.4
          : 1.68;

    const crouchDrop = this.crouchToggled && !this.activeVehicle ? -0.35 : 0;

    const shoulderX = Math.cos(this.camYaw) * presetShoulder;
    const shoulderZ = -Math.sin(this.camYaw) * presetShoulder;

    _lookTarget.set(
      this.playerPos.x + shoulderX * 0.55,
      this.playerPos.y + presetHeight + crouchDrop,
      this.playerPos.z + shoulderZ * 0.55,
    );

    const horizDist = Math.cos(this.camPitch) * presetDist;
    const vertOffset = Math.sin(this.camPitch) * presetDist;

    _camGoal.set(
      _lookTarget.x + Math.sin(this.camYaw) * horizDist + shoulderX * 0.45,
      Math.max(this.playerPos.y + 0.55, _lookTarget.y + vertOffset),
      _lookTarget.z + Math.cos(this.camYaw) * horizDist + shoulderZ * 0.45,
    );

    for (const c of this.colliders) {
      const minY = c.minY ?? 0;
      if (
        c.height > 2 &&
        _camGoal.y >= minY &&
        _camGoal.y <= c.height &&
        _camGoal.x >= c.minX - 0.3 &&
        _camGoal.x <= c.maxX + 0.3 &&
        _camGoal.z >= c.minZ - 0.3 &&
        _camGoal.z <= c.maxZ + 0.3
      ) {
        _camGoal.lerp(_lookTarget, 0.6);
      }
    }

    const lambda = dt >= 0.9 ? 100 : 12;
    this.currentCamPos.lerp(_camGoal, 1 - Math.exp(-lambda * dt));
    this.currentCamLook.lerp(_lookTarget, 1 - Math.exp(-lambda * dt));

    const drunkWeight = Math.min(1, this.drunkTimer / 8);
    if (drunkWeight > 0) {
      _camGoal.x += Math.sin(this.totalTime * 1.9) * 0.28 * drunkWeight;
      _camGoal.y += Math.cos(this.totalTime * 2.3) * 0.14 * drunkWeight;
    }

    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentCamLook);

    const sprinting =
      this.keys.has('ShiftLeft') ||
      this.keys.has('ShiftRight') ||
      this.virtualSprint;
    const speedKmh = this.activeVehicle ? Math.abs(this.activeVehicle.speed) * 3.6 : 0;
    const baseFov =
      this.cameraPreset === 'regen'
        ? 48
        : this.activeVehicle
          ? Math.min(76, 58 + speedKmh * 0.16)
          : sprinting
            ? 65
            : 58;
    const targetFov = baseFov + drunkWeight * Math.sin(this.totalTime * 1.7) * 3.2;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(
        this.camera.fov,
        targetFov,
        8,
        dt,
      );
      this.camera.updateProjectionMatrix();
    }
  }

  private emitSnapshot() {
    const anyCombat = this.npcs.some(
      (n) => n.alertState === 'combat' || n.alertState === 'threaten',
    );
    const anySuspicious = this.npcs.some(
      (n) => n.alertState === 'suspicious' || n.alertState === 'fleeing',
    );
    const stealthState: StealthState = anyCombat
      ? 'exposed'
      : anySuspicious
        ? 'caution'
        : 'hidden';

    const stealthCandidate = this.getStealthKillCandidate();
    const silenceCandidate = this.getSilenceWitnessCandidate();
    const nearVehicle = this.getNearestVehicle(4.0);
    const talkTarget = this.getTalkCandidate();
    const anyInjured = LIMB_IDS.some(
      (id) => this.limbs[id].condition !== 'intact',
    );
    const zoneName = this.getCurrentZoneName();
    const inBoutique = zoneName === 'Atelier Vex Boutique (Interior)';

    const t = UI_STRINGS[this.language];

    let maxSuspicion = 0;
    let maxCallProgress = 0;
    for (const n of this.npcs) {
      if (n.alertState === 'eliminated') continue;
      if (n.suspicion > maxSuspicion) maxSuspicion = n.suspicion;
      if (n.alertState === 'calling_police') {
        const p = THREE.MathUtils.clamp(1 - n.callTimer / 4.8, 0, 1);
        if (p > maxCallProgress) maxCallProgress = p;
      }
    }

    const nearElevator =
      Math.hypot(
        this.playerPos.x - this.hotelVex.elevatorPos.x,
        this.playerPos.z - this.hotelVex.elevatorPos.z,
      ) < 2.6;
    const nearBarWine =
      !this.hasWine &&
      !this.wineDelivered &&
      this.playerPos.distanceTo(this.barWinePos) < 3.4;
    const gentleman = this.npcs.find((n) => n.role === 'gentleman' && n.alertState !== 'eliminated');
    const nearGentleman =
      Boolean(gentleman) &&
      (this.playerPos.distanceTo(gentleman!.position) < 3.4 ||
        this.playerPos.distanceTo(this.villaTablePos) < 3.0);
    const poorNear = this.npcs.find(
      (n) =>
        n.role === 'poor' &&
        n.alertState !== 'eliminated' &&
        !this.helpedNpcIds.has(n.id) &&
        n.position.distanceTo(this.playerPos) < 3.0,
    );
    const nearOakDrive = this.houses.find(
      (h) => h.sideItemPos && !h.sideItemDone && this.playerPos.distanceTo(h.sideItemPos) < 2.6,
    );
    const nearHouseSafe = this.houses.find(
      (h) => !h.robbed && h.unlocked && this.playerPos.distanceTo(h.safePos) < 2.6,
    );
    const nearHouseDoor = this.houses.find(
      (h) => !h.unlocked && this.playerPos.distanceTo(h.doorPos) < 2.8,
    );

    let contextPrompt: string | null = null;
    const chosenBed = this.chosenHotelRoom
      ? this.hotelVex.rooms[this.chosenHotelRoom].bedPos
      : undefined;
    const nearTrashFoot =
      !this.activeVehicle &&
      this.trashStops.find(
        (ts) => !ts.collected && this.playerPos.distanceTo(ts.pos) < 3.2,
      );
    const nearTrashTruck =
      this.activeVehicle?.variant === 'garbage_truck'
        ? this.trashStops.find(
            (ts) => !ts.collected && ts.pos.distanceTo(this.activeVehicle!.position) < 5.5,
          )
        : undefined;

    if (
      this.activeCinematic !== 'none' ||
      this.lockpickMinigameOpen ||
      this.hotelRoomMenuOpen ||
      this.elevatorMenuOpen ||
      this.phoneOpen
    ) {
      contextPrompt = null;
    } else if (nearTrashTruck) {
      contextPrompt = t.promptTruckCollectTrash;
    } else if (this.activeVehicle) {
      contextPrompt = t.promptExitCar;
    } else if (nearTrashFoot) {
      contextPrompt = t.promptCollectTrash;
    } else if (nearElevator) {
      contextPrompt = t.promptElevator;
    } else if (nearBarWine) {
      contextPrompt = t.promptOrderWine;
    } else if (nearGentleman) {
      contextPrompt = this.hasWine && !this.wineDelivered ? t.promptDeliverWine : t.promptMeetGentleman;
    } else if (poorNear) {
      contextPrompt = `${t.promptGiveMoney} · ${poorNear.name}`;
    } else if (nearOakDrive) {
      contextPrompt = t.promptSideMission;
    } else if (nearHouseSafe) {
      contextPrompt = `${t.promptRobSafe} ($${nearHouseSafe.lootCash})`;
    } else if (nearHouseDoor) {
      contextPrompt =
        this.equippedWeapon === 'lockpick'
          ? `${t.promptPickHouseDoor} · ${nearHouseDoor.name}`
          : `${t.promptForceHouseDoor} · ${nearHouseDoor.name}`;
    } else if (
      !this.hotelVex.ledgerStolen &&
      this.hotelVex.suite204Door.unlocked &&
      this.playerPos.distanceTo(this.hotelVex.ledgerPos) < 3.0
    ) {
      contextPrompt = t.promptStealLedger;
    } else if (
      !this.hotelVex.suite204Door.unlocked &&
      this.playerPos.distanceTo(this.hotelVex.suite204Door.doorPos) < 2.8
    ) {
      contextPrompt =
        this.equippedWeapon === 'lockpick'
          ? t.promptPickSuiteDoor
          : t.promptForceSuiteDoor;
    } else if (chosenBed && this.playerPos.distanceTo(chosenBed) < 3.2) {
      contextPrompt = t.promptRestBed;
    } else if (this.playerPos.y < 3.5 && this.playerPos.distanceTo(this.hotelVex.deskPos) < 4.0) {
      contextPrompt = t.promptHotelDesk;
    } else if (silenceCandidate) {
      contextPrompt = `${t.promptSilenceWitness} ${silenceCandidate.name}`;
    } else if (anyInjured && !this.isRegenerating) {
      contextPrompt = t.promptRegen;
    } else if (inBoutique && this.boutiqueGreetingDone) {
      contextPrompt = t.promptChangeOutfit;
    } else if (stealthCandidate && this.wantedLevel > 0) {
      contextPrompt = `${t.promptAssassinate} ${stealthCandidate.name}`;
    } else if (talkTarget) {
      contextPrompt = `${t.promptTalk} ${talkTarget.name}`;
    } else if (nearVehicle) {
      contextPrompt =
        this.realismMode === 'new' && (nearVehicle.isNpcTraffic || nearVehicle.driverModel.visible)
          ? t.promptCarjack
          : nearVehicle.locked
            ? this.equippedWeapon === 'lockpick'
              ? t.promptUnlockCar
              : t.promptSmashCar
            : t.promptEnterCar;
    } else if (stealthCandidate) {
      contextPrompt = `${t.promptStrike} ${stealthCandidate.name}`;
    }

    const cosY = Math.cos(-this.camYaw);
    const sinY = Math.sin(-this.camYaw);
    const radarBlips: RadarBlip[] = this.npcs.map((n) => {
      const dx = (n.position.x - this.playerPos.x) / 125;
      const dz = (n.position.z - this.playerPos.z) / 125;
      return {
        id: n.id,
        x: THREE.MathUtils.clamp(dx * cosY - dz * sinY, -0.95, 0.95),
        z: THREE.MathUtils.clamp(dx * sinY + dz * cosY, -0.95, 0.95),
        role: n.role,
        alertState: n.alertState,
      };
    });

    const limbsClone: LimbMap = {
      leftArm: { ...this.limbs.leftArm },
      rightArm: { ...this.limbs.rightArm },
      leftLeg: { ...this.limbs.leftLeg },
      rightLeg: { ...this.limbs.rightLeg },
      torso: { ...this.limbs.torso },
    };

    const activeCaption =
      this.caption && performance.now() - this.caption.timestamp < 5800
        ? this.caption
        : null;

    const deathReason =
      this.deathReasonKey === 'crash'
        ? t.deathCrash
        : this.deathReasonKey === 'fall_high'
          ? t.deathHighFall
          : this.deathReasonKey === 'fall'
            ? t.deathFall
            : this.deathReasonKey === 'plane_explosion'
              ? t.deathPlaneCrash
              : this.deathReasonKey === 'combat'
                ? t.deathCombat
                : null;

    const nearExtraMission = this.extraMissions.find(
      (m) => !m.completed && this.playerPos.distanceTo(m.pos) < 3.2,
    );

    // Context prompts for new locations & features
    if (!contextPrompt && !this.activeVehicle && this.activeCinematic === 'none') {
      if (
        this.supermarketCheckoutPos &&
        this.playerPos.distanceTo(this.supermarketCheckoutPos) < 3.4
      ) {
        contextPrompt = t.promptSupermarketCheckout;
      } else if (nearExtraMission) {
        if (nearExtraMission.id === 'bank_hack') contextPrompt = t.promptBankHack;
        else if (nearExtraMission.id === 'airport_briefcase') contextPrompt = t.promptAirportBriefcase;
        else if (nearExtraMission.id === 'coast_smuggler') contextPrompt = t.promptCoastPackage;
        else if (nearExtraMission.id === 'sky_relay') contextPrompt = t.promptSkyRelay;
      } else if (
        this.inHoldingCell &&
        this.cellBailPos &&
        this.playerPos.distanceTo(this.cellBailPos) < 3.2
      ) {
        contextPrompt = `${t.promptPayCellBail} ($${Math.min(this.cash, this.holdingCellBail)})`;
      } else if (
        this.policeDeskPos &&
        !this.inHoldingCell &&
        this.playerPos.distanceTo(this.policeDeskPos) < 3.6
      ) {
        contextPrompt = t.promptPoliceDesk;
      } else if (this.airportDeskPos && this.playerPos.distanceTo(this.airportDeskPos) < 3.6) {
        contextPrompt = t.promptTicketCounter;
      } else if (this.planeBoardPos && this.playerPos.distanceTo(this.planeBoardPos) < 4.0) {
        contextPrompt = t.promptBoardPlane;
      } else if (this.mapReturnPos && this.playerPos.distanceTo(this.mapReturnPos) < 3.8) {
        contextPrompt = t.promptReturnFlight;
      } else if (this.getOceanDumpCandidate()) {
        contextPrompt = t.promptOceanDump;
      } else if (this.currentMap === 'prison' && this.prisonStations) {
        const ps = this.prisonStations;
        if (this.playerPos.distanceTo(ps.eatPos) < 3.2) contextPrompt = t.promptPrisonEat;
        else if (this.playerPos.distanceTo(ps.trainPos) < 3.2) contextPrompt = t.promptPrisonTrain;
        else if (this.playerPos.distanceTo(ps.restroomPos) < 3.0) contextPrompt = t.promptPrisonRestroom;
        else if (this.playerPos.distanceTo(ps.sleepPos) < 3.2) contextPrompt = t.promptPrisonSleep;
        else if (this.playerPos.distanceTo(ps.escapePos) < 3.0) {
          contextPrompt = `${t.promptPrisonEscape} (${Math.round(this.prisonEscapeProgress)}%)`;
        }
      }
    }

    const hrs = Math.floor(this.inGameMinutes / 60) % 24;
    const mins = Math.floor(this.inGameMinutes) % 60;
    const inGameTimeStr = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;

    const activeSideMissions: SideMissionItem[] = [];
    if (this.watchedVideoIds.has('vid_oak') || this.oakDriveRecovered) {
      activeSideMissions.push({
        id: 'oak_drive',
        title: t.missionOakTitle,
        done: this.oakDriveRecovered,
      });
    }
    if (this.watchedVideoIds.has('vid_wine') || this.hasWine || this.wineDelivered) {
      activeSideMissions.push({
        id: 'ravenscroft_wine',
        title: t.missionWineTitle,
        done: this.wineDelivered,
      });
    }
    if (this.watchedVideoIds.has('vid_bank') || this.bankDataHacked) {
      activeSideMissions.push({
        id: 'bank_hack',
        title: t.missionBankTitle,
        done: this.bankDataHacked,
      });
    }
    if (this.watchedVideoIds.has('vid_airport') || this.airportBriefcaseRecovered) {
      activeSideMissions.push({
        id: 'airport_briefcase',
        title: t.missionAirportTitle,
        done: this.airportBriefcaseRecovered,
      });
    }
    if (this.watchedVideoIds.has('vid_coast') || this.coastPackageRecovered) {
      activeSideMissions.push({
        id: 'coast_smuggler',
        title: t.missionCoastTitle,
        done: this.coastPackageRecovered,
      });
    }
    if (this.watchedVideoIds.has('vid_sky') || this.skyRelayHacked) {
      activeSideMissions.push({
        id: 'sky_relay',
        title: t.missionSkyTitle,
        done: this.skyRelayHacked,
      });
    }
    const trashTotal = this.trashStops.length || 5;
    const trashCollected = this.trashCollectedIds.size;
    const trashMissionDone = trashCollected >= trashTotal;
    if (this.watchedVideoIds.has('vid_trash') || trashCollected > 0) {
      activeSideMissions.push({
        id: 'trash_route',
        title: `${t.missionTrashTitle} (${trashCollected}/${trashTotal})`,
        done: trashMissionDone,
      });
    }

    const missionsCompleted =
      (this.oakDriveRecovered ? 1 : 0) +
      (this.wineDelivered ? 1 : 0) +
      (this.hotelHeistState === 'completed' ? 1 : 0) +
      (this.bankDataHacked ? 1 : 0) +
      (this.airportBriefcaseRecovered ? 1 : 0) +
      (this.coastPackageRecovered ? 1 : 0) +
      (this.skyRelayHacked ? 1 : 0) +
      (trashMissionDone ? 1 : 0);

    const inSupermarket =
      this.currentMap === 'city' &&
      (zoneName.includes('SuperMart') || zoneName.includes('Corner Mart'));

    const canSurrender =
      this.wantedLevel >= 1 &&
      !this.inHoldingCell &&
      this.currentMap !== 'prison' &&
      this.currentMap !== 'plane_incident' &&
      this.activeCinematic === 'none';

    this.onSnapshot({
      phase: this.phase,
      language: this.language,
      playMode: this.playMode,
      realismMode: this.realismMode,
      mpRoomCode: this.mpRoomCode,
      mpConnectedPlayers: this.mpConnectedPlayers,
      mpStatus: this.mpStatus,
      weather: this.weather,
      weatherVisibilityPct: Math.round(
        WEATHER_CONFIGS[this.weather].sightMult * 100,
      ),
      inGameTimeStr,
      currentMap: this.currentMap,
      hasPlaneTicketTo: this.hasPlaneTicketTo,
      ticketKioskOpen: this.ticketKioskOpen,
      policeMenuOpen: this.policeMenuOpen,
      arrestedFighters: [...this.arrestedFighters],
      companionCount: this.npcs.filter((n) => n.isCompanion && n.alertState !== 'eliminated').length,
      inHoldingCell: this.inHoldingCell,
      holdingCellBail: Math.min(this.cash, this.holdingCellBail),
      prisonNeeds: { ...this.prisonNeeds },
      prisonEscapeProgress: Math.round(this.prisonEscapeProgress),
      planeIntegrity: this.planeIntegrity,
      elevatorRiding: this.elevatorRiding,
      canSurrender,
      cash: this.cash,
      hasWine: this.hasWine,
      wineDelivered: this.wineDelivered,
      drunkTimer: this.drunkTimer,
      consumableInventory: { ...this.consumableInventory },
      equippedConsumable: this.equippedConsumable,
      trashCollected,
      trashTotal,
      trashMissionDone,
      hotelFloor: this.getHotelFloor(),
      elevatorMenuOpen: this.elevatorMenuOpen,
      phoneOpen: this.phoneOpen,
      watchedVideoIds: Array.from(this.watchedVideoIds),
      revealedHouses: Array.from(this.revealedHouses),
      robbedHouses: Array.from(this.robbedHouses),
      peopleHelped: this.peopleHelped,
      suitRewardClaimed: this.suitRewardClaimed,
      supermarketOpen: this.supermarketOpen,
      inSupermarket,
      armor: this.armor,
      missionsCompleted,
      bankDataHacked: this.bankDataHacked,
      airportBriefcaseRecovered: this.airportBriefcaseRecovered,
      coastPackageRecovered: this.coastPackageRecovered,
      skyRelayHacked: this.skyRelayHacked,
      activeSideMissions,
      health: Math.round(this.health),
      maxHealth: this.maxHealth,
      stamina: Math.round(this.stamina),
      wantedLevel: this.wantedLevel,
      equippedWeapon: this.equippedWeapon,
      outfit: this.currentOutfit,
      appearanceMenuOpen: this.appearanceMenuOpen,
      lockpickMinigameOpen: this.lockpickMinigameOpen,
      nearCarLocked: Boolean(nearVehicle?.locked),
      hotelRoomMenuOpen: this.hotelRoomMenuOpen,
      chosenHotelRoom: this.chosenHotelRoom,
      hotelHeistState: this.hotelHeistState,
      policeResponding: this.policeDispatch.active,
      activeCinematic: this.activeCinematic,
      suspicionLevel: maxSuspicion,
      policeCallProgress: maxCallProgress,
      wantedPostersCount: this.wantedPosters.filter((p) => p.posted).length,
      canSilenceWitness: Boolean(silenceCandidate),
      weaponWheelOpen: this.weaponWheelOpen,
      isCrouching: this.crouchToggled,
      isSprinting:
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight') ||
        this.virtualSprint,
      isRegenerating: this.isRegenerating,
      activeRegenStage: this.activeRegenStage,
      isRagdoll: this.isRagdoll,
      deathReason,
      inVehicle: Boolean(this.activeVehicle),
      vehicleSpeedKmh: this.activeVehicle
        ? Math.round(Math.abs(this.activeVehicle.speed) * 3.6)
        : 0,
      limbs: limbsClone,
      targetsRemaining: this.npcs.filter(
        (n) => n.role === 'target' && n.alertState !== 'eliminated',
      ).length,
      totalTargets: this.npcs.filter((n) => n.role === 'target').length,
      guardsEliminated: this.npcs.filter(
        (n) => n.alertState === 'eliminated',
      ).length,
      totalEnemies: this.npcs.length,
      stealthState,
      currentZone: zoneName,
      contextPrompt,
      talkTarget,
      cameraPreset: this.cameraPreset,
      pointerLocked: this.pointerLocked,
      ttsStatus: this.ttsStatus,
      caption: activeCaption,
      radarBlips,
      kunaiCooldown: Math.min(1, this.kunaiCooldown / 1.1),
      elapsedSeconds: Math.floor(this.elapsedSeconds),
    });
  }

  public dispose() {
    this.disposed = true;
    this.disconnectMultiplayer();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.sound.setSupermarketMusic(false);

    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    document.removeEventListener(
      'pointerlockchange',
      this.handlePointerLockChange,
    );
    const dom = this.renderer.domElement;
    dom.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    dom.removeEventListener('touchstart', this.handleTouchStart);
    dom.removeEventListener('touchmove', this.handleTouchMove);
    dom.removeEventListener('touchend', this.handleTouchEnd);
    dom.removeEventListener('touchcancel', this.handleTouchEnd);
    dom.removeEventListener('contextmenu', this.handleContextMenu);
    dom.removeEventListener('webglcontextlost', this.handleWebglLost);

    this.sound.dispose();
    this.textures.dispose();
    this.decals.forEach((m) => {
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    });
    this.clearParticlesAndDebris();
    this.disposables.forEach((d) => {
      try {
        d.dispose();
      } catch {
        // ignore
      }
    });
    this.persistentDisposables.forEach((d) => {
      try {
        d.dispose();
      } catch {
        // ignore
      }
    });
    this.birdDisposables.forEach((d) => d.dispose());
    this.npcs.forEach((n) => n.rig.disposables.forEach((d) => d.dispose()));
    this.kunaiGeo.dispose();
    this.kunaiMat.dispose();
    this.bulletGeo.dispose();
    this.bulletMat.dispose();
    this.playerBulletMat.dispose();
    if (this.introBulletMesh) {
      this.scene.remove(this.introBulletMesh);
      this.introBulletMesh.geometry.dispose();
      (this.introBulletMesh.material as THREE.Material).dispose();
    }
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
