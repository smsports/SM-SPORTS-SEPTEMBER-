
export enum PlayerCategory {
  Batsman = "Batsman",
  Bowler = "Bowler",
  AllRounder = "All-Rounder",
  Wicketkeeper = "Wicketkeeper",
}

export interface PlayerRole {
    id?: string;
    name: string;
    basePrice: number; // Default base price for this role
}

export interface Player {
  id: number | string;
  name: string;
  photoUrl: string;
  category: string; // Auction Category (Group: MVP, Set 1, Uncapped)
  role: string;     // Player Type (Skill: Batsman, Bowler)
  basePrice: number;
  nationality: string;
  speciality: string; // Kept for backward compat, usually same for role
  stats: {
    matches: number;
    runs: number;
    wickets: number;
  };
  status?: 'SOLD' | 'UNSOLD' | 'TRADED' | 'POOL';
  soldPrice?: number;
  soldTo?: string;
  isTraded?: boolean;
  mobile?: string;
  jerseyName?: string;
  jerseyNumber?: string | number;
  jerseySize?: string;
  isCaptain?: boolean;
  [key: string]: any;
}

export interface PromoCode {
    id?: string;
    code: string;
    discountType: 'PERCENT' | 'FLAT';
    discountValue: number;
    maxClaims: number;
    currentClaims: number;
    expiryDate: number;
    active: boolean;
}

export interface RegisteredPlayer {
    id: string;
    fullName: string;
    mobile: string;
    playerType: string;
    gender: string;
    dob: string;
    profilePic: string;
    paymentScreenshot?: string;
    razorpayOrderId?: string;
    razorpayPaymentId?: string;
    razorpaySignature?: string;
    paymentStatus?: 'FREE' | 'PENDING' | 'PENDING_PAYMENT' | 'PAID' | 'COMPLETED' | 'FAILED' | 'REFUNDED' | 'ADMIN_EXEMPT';
    paymentMethod?: string;
    amountPaid?: number;
    amountExpected?: number;
    finalFeePaid?: number;
    paymentVerifiedAt?: number;
    paymentVerifiedVia?: string;
    isDraft?: boolean;
    draftUpdatedAt?: number;
    lastPaymentError?: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    submittedAt: number;
    [key: string]: any; // For custom fields
}

export interface Team {
  id: number | string;
  teamCode?: string; // Automatically generated like T001, T002
  name: string;
  shortName?: string;
  owner: string; // Owner name
  ownerName?: string;
  ownerPhone?: string;
  ownerPhoto?: string;
  isOwnerCaptain?: boolean;
  captainId?: string | number;
  captainName?: string;
  captainPhoto?: string;
  logoUrl: string;
  budget: number;
  players: Player[];
  minPlayers?: number;
  maxPlayers?: number;
  password?: string; // Added password for team login
}

export interface Bid {
  teamId: number | string;
  amount: number;
}

export enum AuctionStatus {
  NotStarted = "NOT_STARTED",
  InProgress = "IN_PROGRESS",
  Paused = "PAUSED",
  Sold = "SOLD",
  Unsold = "UNSOLD",
  Finished = "FINISHED",
}

export interface AuctionLog {
  id?: string;
  message: string;
  timestamp: number;
  type: 'SYSTEM' | 'BID' | 'SOLD' | 'UNSOLD' | 'TRADE' | 'DRAFT_PICK_REQUEST' | 'CURATOR_ACTION';
  requestId?: string;
  auctionId?: string;
  playerId?: string;
  playerName?: string;
  teamId?: string;
  teamName?: string;
  price?: number;
  round?: number;
  turnIndex?: number;
  status?: 'PENDING' | 'PROCESSED' | 'ERROR';
  requestedAt?: number;
  requiresApproval?: boolean;
}

export interface PendingDraftPickRequest {
  requestId: string;
  auctionId: string;
  playerId: string;
  playerName: string;
  teamId: string;
  teamName: string;
  price: number;
  round: number;
  turnIndex: number;
  status: 'PENDING' | 'PROCESSED' | 'ERROR';
  requestedAt: number;
  errorMessage?: string;
  source?: 'SCORING_ASSETS' | 'AUCTION_LOGS' | 'BROADCAST';
  logDocId?: string;
  requiresApproval?: boolean;
}

export interface TradeRecord {
    id?: string;
    auctionId: string;
    team1Id: string;
    team2Id: string;
    team1PlayerIds: string[]; // Players moving FROM Team 1 TO Team 2
    team2PlayerIds: string[]; // Players moving FROM Team 2 TO Team 1
    cashAmount: number;       // Amount paid by Team 1 to Team 2
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    createdAt: number;
    processedAt?: number;
    processedBy?: string;
    notes?: string;
}

export interface BidIncrementSlab {
    from: number;
    increment: number;
}

export interface AuctionCategory {
    id?: string;
    name: string;
    basePrice: number;
    minPerTeam: number;
    maxPerTeam: number;
    bidIncrement: number;
    bidLimit: number;
    slabs: BidIncrementSlab[];
    order?: number;
}

export interface Sponsor {
    id: string;
    name: string;
    imageUrl: string;
}

export interface SponsorConfig {
    showOnOBS: boolean;
    showOnProjector: boolean;
    showTickerOnOBS?: boolean; // New: Independent ticker control for OBS
    showTickerOnProjector?: boolean; // New: Independent ticker control for Projector
    showHighlights?: boolean; // Global fallback or deprecated
    loopInterval: number; // seconds
}

export type ProjectorLayout = 'STANDARD' | 'IPL' | 'IPL_2027' | 'MODERN' | 'ADVAYA' | 'NEON' | 'FUTURISTIC';
export type OBSLayout = 'STANDARD' | 'EMERALD_GOLD' | 'MINIMAL' | 'VERTICAL' | 'ADVAYA' | 'IPL' | 'IPL_2027';

export type AdminViewType = 'SQUAD' | 'PURSES' | 'UNSOLD' | 'SOLD' | 'TOP_BUY' | 'TOP_5' | 'TRADING' | 'NONE';

export interface AdminViewOverride {
    type: AdminViewType;
    data?: any; // e.g. { teamId: '...' }
}

export type BiddingStatus = 'ON' | 'PAUSED' | 'HIDDEN';

export interface SpinWheelItem {
  id: string;
  name: string;
  type: 'TEAM' | 'PLAYER' | 'CUSTOM';
  logoUrl?: string;
  category?: string;
  role?: string;
  basePrice?: number;
  color?: string;
  shortName?: string;
}

export interface SpinWheelState {
  isActive: boolean; // Whether wheel broadcast overlay is active
  showOnProjector: boolean; // Broadcast to projector screen
  showOnOBS: boolean; // Broadcast to OBS stream overlay
  mode: 'TEAMS' | 'PLAYERS' | 'CUSTOM';
  items: SpinWheelItem[];
  isSpinning: boolean;
  targetIndex?: number;
  targetRotation?: number; // Total degrees to rotate
  spinDuration?: number; // Duration of spin in ms (default ~5000ms)
  spinStartTime?: number; // Timestamp when spin started
  winner?: SpinWheelItem | null;
  showWinnerPopup?: boolean;
  updatedAt?: number;
}

export interface AuctionState {
  players: Player[];
  teams: Team[];
  unsoldPlayers: Player[]; // This is the pool of available players
  categories: AuctionCategory[]; // Available categories with rules
  roles: PlayerRole[]; // Added Roles to State
  status: AuctionStatus;
  currentPlayerId: string | number | null; // Source of truth for current player
  currentPlayerIndex: number | null; // Derived helper
  currentBid: number | null;
  highestBidder: Team | null;
  highestBidderId?: string | number | null;
  timer: number;
  bidIncrement: number; // Global fallback increment
  bidSlabs?: BidIncrementSlab[]; // Global fallback slabs
  auctionLog: AuctionLog[];
  biddingStatus: BiddingStatus; // Replaces biddingEnabled
  playerSelectionMode: 'MANUAL' | 'AUTO';
  auctionLogoUrl?: string;
  tournamentName?: string;
  fullTournamentName?: string;
  season?: string;
  sport?: string;
  sponsors: Sponsor[];
  sponsorConfig: SponsorConfig;
  projectorLayout: ProjectorLayout;
  obsLayout: OBSLayout;
  adminViewOverride: AdminViewOverride | null;
  registrationConfig?: RegistrationConfig; // Added for central management and size monitoring
  registrations: RegisteredPlayer[]; // Full profiles from registration form
  maxPlayersPerTeam?: number; // Global Squad Limit
  basePrice: number; // Global fallback base price
  systemLogoUrl?: string; // Global System Branding Logo
  systemTagline?: string; // Global System Branding Tagline
  isPaid?: boolean; // Per-auction payment status
  planId?: string; // Plan ID associated with auction
  autoDeleteAt?: number; // Scheduled deletion timestamp
  isLifetime?: boolean; // No auto-delete flag
  hideScoringSection?: boolean; // Global toggle for scoring section
  unlimitedPurse?: boolean; // Toggle for purse validation
  autoReserveFunds?: boolean; // Toggle for smart purse reservation
  createdBy?: string; // UID of the user who created this auction
  successAdPosterUrl?: string; // Global ad poster shown after successful registration
  isAdPosterEnabled?: boolean; // Toggle for global ad poster
  globalJerseyUrl?: string; // Global plain jersey image
  globalJerseyOverlayUrl?: string; // Global transparent overlay image
  defaultRetentionDays?: number; // Global default retention/deletion period in days
  createdAt?: number; // Date when the auction was created
  spinWheelState?: SpinWheelState | null; // Dedicated spinning wheel state for projector and OBS overlay
  auctionType?: 'BIDDING' | 'DRAFT_BOARD'; // 'BIDDING' (Standard live bidding) or 'DRAFT_BOARD' (Category-wise turn draft)
  draftBoardState?: DraftBoardState | null; // Dedicated draft board round, turn, timer, and pick state
  customAudio?: CustomAudioConfig; // Uploaded custom sounds for Sold, Time Up, Unsold
  soldPopupDurationSeconds?: number; // Configurable duration (seconds) for SOLD popup across screens
  curatorPassword?: string; // Optional password set by Admin to lock Curator Portal access
  hidePlayerNumbers?: boolean; // Admin toggle to hide/show player numbers across all displays
  fullscreenPhotoProjector?: boolean; // Display current bidding player photo fullscreen on Projector
  fullscreenPhotoOBS?: boolean; // Display current bidding player photo fullscreen on OBS
  autoModeProjector?: boolean; // Auto-cycle Purses/Top 5/Squads after 10s SOLD hold on Projector
  autoModeOBS?: boolean; // Auto-cycle Purses/Top 5/Squads after 10s SOLD hold on OBS
  highBidPurseEnabled?: boolean; // Slide in Top Team Purses mini-table in OBS on high bids
  highBidPurseThreshold?: number; // Bid amount above which mini-table slides in (default 30000)
  highBidPurseCloseAfterSec?: number; // Seconds before mini-table automatically slides closed (default 8)
  highBidPurseCloseAmount?: number; // Optional upper bid amount at which mini-table auto-closes immediately
  lastSoldAt?: number | null; // Timestamp (ms) of last SOLD event for synchronized 10s auto-mode countdown
}

export type AuctionType = 'BIDDING' | 'DRAFT_BOARD';

export type ObsDraftDisplayMode =
  | 'FULL_BOARD'
  | 'CURRENT_TEAM_ONLY'
  | 'BOTTOM_CATEGORY_STRIP'
  | 'TOP_HEADER_ONLY'
  | 'HIDDEN';

export interface CustomAudioConfig {
  soldMusicUrl?: string;
  soldMusicName?: string;
  timeUpMusicUrl?: string;
  timeUpMusicName?: string;
  unsoldMusicUrl?: string;
  unsoldMusicName?: string;
}

export interface DraftPickHistory {
  id: string;
  round: number;
  pickNumber: number;
  teamId: string | number;
  teamName: string;
  teamLogo?: string;
  playerId: string | number;
  playerName: string;
  playerCategory: string;
  playerRole?: string;
  playerPhoto?: string;
  soldPrice: number;
  timestamp: number;
}

export interface DraftCelebrationData {
  playerId: string | number;
  playerName: string;
  playerPhoto?: string;
  role?: string;
  category?: string;
  jerseyNumber?: string | number;
  teamId: string | number;
  teamName: string;
  teamLogo?: string;
  timestamp: number;
}

export interface DraftUnsoldEventData {
  playerId?: string | number;
  playerName: string;
  playerPhoto?: string;
  role?: string;
  category?: string;
  timestamp: number;
}

export interface DraftBoardState {
  currentRound: number;
  roundStatus: 'IDLE' | 'IN_PROGRESS' | 'ROUND_COMPLETED' | 'PAUSED' | 'COMPLETED' | 'FINISHED';
  currentTurnIndex: number; // index in roundOrder
  currentTeamId: string | number | null;
  turnTimerSeconds: number; // e.g. 30, 45, 60, 90
  timerTimeRemaining: number;
  isTimerRunning: boolean;
  timerStartedAt?: number;
  roundOrder: (string | number)[]; // list of team IDs in current round
  orderType: 'SNAKE' | 'LINEAR' | 'MANUAL';
  displayMode?: 'GRID' | 'TABLE'; // Active layout mode for admin draft board
  projectorLayoutMode?: 'ROWS' | 'COLUMNS' | 'GRID' | 'TABLE'; // Broadcast layout mode: ROWS (Left Category Rows), COLUMNS, GRID, TABLE
  broadcastView?: 'PLAYERS' | 'SQUADS' | 'SUMMARY'; // Broadcast view: PLAYERS draft board vs TEAMS squad vs SUMMARY
  broadcastCategoryFilter?: string; // 'ALL' or specific category name to show only necessary category
  selectedTeamSquadId?: string | number | 'ALL'; // When broadcastView is SQUADS, show all teams or specific team
  broadcastTheme?: 'DARK_OBSIDIAN' | 'IPL_NAVY' | 'ADVAYA_GOLD' | 'NEON_STADIUM' | 'CRIMSON_DYNASTY' | 'STUDIO_LIGHT'; // Multiple themes
  isAudioMuted?: boolean; // Admin broadcast sound mute
  selectedPlayerId?: string | number | null; // currently focused/nominated card
  autoAllotEnabled?: boolean; // When true, clicking on a player in draft board auto-allots to the picking team
  targetPickingTeamId?: string | number | 'CURRENT_TURN'; // Which team the player picking round is for
  teamPickingEnabled?: boolean; // Admin toggle to allow or disable player picking in team login
  pickRequestApprovalEnabled?: boolean; // Admin toggle: require manual Admin approval for team picks
  lastSoldCelebration?: DraftCelebrationData | null; // Configurable broadcast sold celebration popup
  lastUnsoldEvent?: DraftUnsoldEventData | null; // Unsold player announcement event
  soldPopupDurationSeconds?: number; // Configurable duration in seconds (default 5, 0 = Off)
  customAudio?: CustomAudioConfig; // Custom audio URLs/asset refs for Sold, Time Up, Unsold
  obsDisplayMode?: ObsDraftDisplayMode; // OBS overlay minimal/video-friendly display mode
  obsCategoryFilter?: string; // Specific category shown in OBS bottom strip
  obsTransparentBg?: boolean; // Keep OBS canvas transparent for live video feed
  categoryOrder?: string[]; // Custom category display order set by Admin
  hidePlayerNumbers?: boolean; // Toggle to hide player numbers across all displays
  wishlistPlayerIds?: string[]; // Admin-curated shortlist/wishlist player IDs synced to boards
  history: DraftPickHistory[]; // supports undo
  updatedAt?: number;
}

export enum UserRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  ADMIN = 'ADMIN',
  TEAM_OWNER = 'TEAM_OWNER',
  VIEWER = 'VIEWER',
  SUPPORT = 'SUPPORT'
}

export interface UserPlan {
    type: 'FREE' | 'BASIC' | 'PREMIUM' | 'ENTERPRISE';
    maxTeams: number;
    maxAuctions: number;
    expiresAt?: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  name?: string;
  role: UserRole;
  teamId?: number | string; // If role is TEAM_OWNER
  plan?: UserPlan;
}

export interface SupportTicket {
    id: string;
    userId: string;
    userName: string;
    userEmail: string;
    auctionId?: string;
    subject: string;
    status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    staffId?: string;
    staffName?: string;
    createdAt: number;
    updatedAt: number;
}

export interface SupportMessage {
    id: string;
    ticketId: string;
    senderId: string;
    senderName: string;
    senderRole: UserRole;
    text: string;
    timestamp: number;
}

export interface SystemPopup {
    id?: string;
    title: string;
    message: string;
    imageUrl?: string;
    showImage: boolean;
    showText: boolean;
    delaySeconds: number;
    okButtonText: string;
    closeButtonText: string;
    expiryDate: number;
    isActive: boolean;
    createdAt: number;
}

export type FieldType = 'text' | 'number' | 'email' | 'select' | 'date' | 'file' | 'textarea';

export interface FormField {
    id: string;
    label: string;
    type: FieldType;
    required: boolean;
    options?: string[]; // For select inputs
    placeholder?: string;
}

export interface TeamPlayerCode {
    code: string;
    isUsed: boolean;
    usedBy?: string;
}

export interface RecollectionFormField {
    id: string;
    label: string;
    type: 'text' | 'dropdown' | 'checkbox' | 'date' | 'photo' | 'textarea';
    options?: string[]; // For dropdowns
    required?: boolean;
}

export interface RecollectionForm {
    id: string;
    auctionId: string;
    title: string;
    note: string;
    fields: RecollectionFormField[];
    isEnabled: boolean;
    createdAt: number;
    updatedAt: number;
}

export interface RecollectionResponse {
    id: string;
    formId: string;
    auctionId: string;
    playerMobile?: string; // Optional identifier if they provide it
    playerName?: string;
    responses: {
        [fieldId: string]: any;
    };
    submittedAt: number;
}

export interface CaptainCode {
    id?: string;
    code: string;
    assignedTo: string;
    teamName?: string;
    usageLimit: number;
    currentUsage: number;
    isActive: boolean;
    createdAt: number;
    teamCodes?: TeamPlayerCode[];
    teamMaxPlayers?: number;
    teamUsedCount?: number;
}

export interface RegistrationCode {
    id?: string;
    code: string;
    assignedTo: string;
    usageLimit: number;
    currentUsage: number;
    isActive: boolean;
    createdAt: number;
    waiveFee?: boolean;
    redemptions?: {
        playerName: string;
        registeredAt: number;
        registrationID?: string;
    }[];
}

export interface WelcomePopupConfig {
    isEnabled: boolean;
    message: string;
    autoCloseTimer: number; // in seconds
}

export type RegistrationFormSectionId =
    | 'landing'
    | 'details'
    | 'personal'
    | 'role'
    | 'custom'
    | 'jersey'
    | 'payment'
    | 'rules'
    | 'success';

export interface RegistrationFormPopup {
    id: string;
    isEnabled: boolean;
    title: string;
    message: string;
    imageUrl?: string;
    buttonText?: string;
    autoCloseTimer: number; // 0 = manual close only, >0 = auto-close seconds
    sections: RegistrationFormSectionId[];
    displayFrequency?: 'ONCE_PER_PAGE' | 'EVERY_VISIT' | 'ONCE_PER_SESSION';
}

export interface OrganizerContact {
    name: string;
    phone: string;
}

export interface BasicFieldConfig {
    show: boolean;
    required: boolean;
}

export interface ShowcaseImage {
    imageUrl: string;
    caption: string;
}

export interface RegistrationConfig {
    isEnabled: boolean;
    registrationStatus?: 'OPEN' | 'CLOSED';
    autoApprove?: boolean;
    includePayment: boolean; 
    paymentMethod?: 'MANUAL' | 'RAZORPAY';
    razorpayKey?: string;
    razorpaySecret?: string;
    razorpayWebhookSecret?: string;
    isPublic: boolean; 
    hideLandingPage?: boolean;
    fee: number;
    upiId: string;
    upiName: string;
    qrCodeUrl: string;
    terms: string;
    bannerUrl?: string; 
    logoUrl?: string;
    theme?: 'DEFAULT' | 'ADVAYA' | 'NAVY_GOLDEN' | 'CLASSIC_NEON';
    showcaseImages?: ShowcaseImage[];
    customSuccessMessage?: string;
    welcomePopup?: WelcomePopupConfig;
    formPopups?: RegistrationFormPopup[];
    welcomePosterUrl?: string;
    maxRegistrations?: number;
    hideProgressBar?: boolean;
    reserveSlotsEnabled?: boolean;
    reserveSlotsCount?: number;
    rules?: string;
    closedMessage?: string;
    organizerContacts?: OrganizerContact[];
    enableWaitlist?: boolean;
    waitlistMessage?: string;
    enableCaptainCodes?: boolean;
    enablePlayerCodes?: boolean;
    jerseyDetailsEnabled?: boolean;
    jerseyUrl?: string;
    jerseyFields?: {
        name: BasicFieldConfig;
        number: BasicFieldConfig;
        size: BasicFieldConfig & { options: string[] };
    };
    customFields: FormField[];
    basicFields?: {
        name: BasicFieldConfig;
        dob: BasicFieldConfig;
        photo: BasicFieldConfig;
        mobile: BasicFieldConfig;
        gender: BasicFieldConfig;
        role: BasicFieldConfig;
    };
}

export interface AuctionSetup {
    id?: string;
    title: string;
    season?: string;
    sport: string;
    date: string;
    venue?: string;
    plan: string;
    totalTeams: number;
    purseValue: number;
    basePrice: number;
    bidIncrement: number;
    slabs?: BidIncrementSlab[]; // Global slabs for auction
    playersPerTeam: number;
    status: 'DRAFT' | 'LIVE' | 'COMPLETED';
    createdAt: number;
    createdBy?: string;
    registrationConfig?: RegistrationConfig;
    logoUrl?: string;
    bannerUrl?: string;
    playerSelectionMode?: 'MANUAL' | 'AUTO';
    sponsors?: Sponsor[];
    sponsorConfig?: SponsorConfig;
    projectorLayout?: ProjectorLayout;
    obsLayout?: OBSLayout;
    isPaid?: boolean; // Per-auction payment status
    planId?: string; // Plan ID associated with auction
    autoDeleteAt?: number; // Scheduled deletion timestamp
    isLifetime?: boolean; // No auto-delete flag
    razorpayAuthorized?: boolean; // SUPER ADMIN controlled authorization
    dateTBD?: boolean;
    matchesDate?: string;
    eventVenue?: string;
    fullTournamentName?: string;
    unlimitedPurse?: boolean;
    autoReserveFunds?: boolean;
    auctionLog?: AuctionLog[];
    auctionType?: 'BIDDING' | 'DRAFT_BOARD';
    draftBoardState?: DraftBoardState | null;
    customAudio?: CustomAudioConfig;
    soldPopupDurationSeconds?: number;
}

export type ScoreboardTheme = 'ICC_T20_2010' | 'ICC_T20_2012' | 'ICC_T20_2014' | 'ICC_T20_2016' | 'ICC_T20_2021' | 'ICC_T20_2022' | 'ICC_T20_2024' | 'CWC_2023' | 'DEFAULT';
export type OverlayView = 'DEFAULT' | 'I1BAT' | 'I1BALL' | 'I2BAT' | 'I2BALL' | 'SUMMARY' | 'FOW' | 'B1' | 'B2' | 'BOWLER' | 'TARGET' | 'PARTNERSHIP' | 'DECISION' | 'ANIMATION' | 'POINTS_TABLE' | 'TOP_BATTERS' | 'TOP_BOWLERS' | 'TOP_STRIKERS' | 'MOM' | 'PLAYER_STATS';
export type OverlayAnimation = 'NONE' | 'FOUR' | 'SIX' | 'WICKET' | 'FREE_HIT';
export type DecisionStatus = 'NONE' | 'PENDING' | 'OUT' | 'NOT_OUT';

export interface ScoringAsset {
    id: string;
    name: string;
    url: string;
    type: 'FRAME' | 'BACKGROUND' | 'LOGO';
    createdBy: string;
    createdAt: number;
}

export interface BallRecord {
    ballNumber: number;
    overNumber: number;
    bowlerId: string;
    batsmanId: string;
    runs: number;
    isWide: boolean;
    isNoBall: boolean;
    isWicket: boolean;
    isBye: boolean;
    isLegBye: boolean;
    extras: number;
}

export interface BatsmanStats {
    playerId: string;
    name: string;
    runs: number;
    balls: number;
    fours: number;
    sixes: number;
    isStriker: boolean;
    outBy?: string;
}

export interface BowlerStats {
    playerId: string;
    name: string;
    overs: number;
    ballsBowled: number;
    runsConceded: number;
    wickets: number;
    maidens: number;
}

export interface InningsState {
    battingTeamId: string;
    bowlingTeamId: string;
    totalRuns: number;
    wickets: number;
    overs: number;
    ballsInCurrentOver: number;
    currentRunRate: number;
    extras: {
        wides: number;
        noBalls: number;
        byes: number;
        legByes: number;
    };
    strikerId: string | null;
    nonStrikerId: string | null;
    currentBowlerId: string | null;
    batsmen: { [key: string]: BatsmanStats };
    bowlers: { [key: string]: BowlerStats };
    recentBalls: BallRecord[];
}

export interface Match {
    id: string;
    auctionId: string;
    sourceType: 'AUCTION' | 'TOURNAMENT';
    teamAId: string;
    teamBId: string;
    teamAName: string;
    teamBName: string;
    totalOvers: number;
    status: 'SCHEDULED' | 'LIVE' | 'COMPLETED';
    currentInnings: 1 | 2;
    createdAt: number;
    innings: {
        [key: number]: InningsState;
    };
    overlay?: {
        theme: ScoreboardTheme;
        currentView: OverlayView;
        decision?: DecisionStatus;
        animation?: OverlayAnimation;
        backgroundGraphicUrl?: string;
        momId?: string;
        statsPlayerId?: string;
        customMessage?: string;
        teamAColor?: string;
        teamBColor?: string;
    };
}

export interface Tournament {
    id?: string;
    name: string;
    createdAt: number;
    createdBy?: string;
}

export type LiveStreamStatus = 'LIVE' | 'UPCOMING' | 'ENDED';
export type StreamVisibility = 'PUBLIC' | 'UNLISTED' | 'PRIVATE';
export type PlayerGradientPreset = 'JIO_GOLD' | 'CYBER_NEON' | 'CRIMSON_FIRE' | 'EMERALD_PULSE';

export interface LiveScoreSnapshot {
    teamAName?: string;
    teamAScore?: string;
    teamAOvers?: string;
    teamBName?: string;
    teamBScore?: string;
    teamBOvers?: string;
    statusNote?: string;
    target?: string;
    venue?: string;
}

export interface LiveStreamItem {
    id: string;
    title: string;
    subtitle?: string;
    tournamentName: string;
    youtubeUrl: string;
    youtubeVideoId?: string;
    streamVisibility: StreamVisibility;
    status: LiveStreamStatus;
    scheduledAt?: string;
    linkedMatchId?: string;
    playerGradientPreset?: PlayerGradientPreset;
    scoreSnapshot?: LiveScoreSnapshot;
    isFeatured?: boolean;
    fromChannel?: boolean;
    metaText?: string;
    durationText?: string;
    createdAt: number;
    updatedAt: number;
}

export interface LiveStreamSettings {
    noLiveFallbackTitle: string;
    noLiveFallbackSubtitle?: string;
    youtubeChannelUrl?: string;
    autoSyncChannel?: boolean;
    streams: LiveStreamItem[];
    updatedAt: number;
}

export interface CategoryArrangementSlot {
    playerId: string | number;
    playerName: string;
    category: string;
}

export interface CategoryArrangementDraft {
    id?: string;
    auctionId: string;
    categoryId: string; 
    slots: { [key: string]: CategoryArrangementSlot }; 
    updatedAt: number;
}

export interface AuctionContextType {
  state: AuctionState;
  userProfile: UserProfile | null;
  setUserProfile: (profile: UserProfile | null) => void;
  placeBid: (teamId: string | number, amount: number) => Promise<void>;
  sellPlayer: (teamId?: string | number, customPrice?: number) => Promise<void>;
  passPlayer: () => Promise<void>;
  correctPlayerSale: (playerId: string, newTeamId: string | null, newPrice: number) => Promise<void>;
  startAuction: (specificPlayerId?: string | number) => Promise<boolean>;
  undoPlayerSelection: () => Promise<void>;
  endAuction: () => Promise<void>;
  resetAuction: () => Promise<void>;
  resetCurrentPlayer: () => Promise<void>;
  resetUnsoldPlayers: () => Promise<void>;
  updateBiddingStatus: (status: BiddingStatus) => Promise<void>;
  updateSponsorConfig: (config: SponsorConfig) => Promise<void>;
  toggleSelectionMode: () => Promise<void>;
  updateTheme: (type: 'PROJECTOR' | 'OBS', layout: string) => Promise<void>;
  setAdminView: (view: AdminViewOverride | null) => Promise<void>;
  initiateTrade: (trade: Omit<TradeRecord, 'processedAt' | 'processedBy'>) => Promise<void>;
  processTrade: (tradeId: string, action: 'APPROVE' | 'REJECT') => Promise<void>;
  logout: () => Promise<void>;
  error: string | null;
  joinAuction: (id: string) => void;
  activeAuctionId: string | null;
  nextBid: number;
  repairAuctionDocument: () => Promise<boolean>;
  updateSpinWheelState: (wheelState: SpinWheelState | null) => Promise<void>;
  updateAuctionType: (type: AuctionType) => Promise<void>;
}
