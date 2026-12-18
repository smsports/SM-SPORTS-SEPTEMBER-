
import React, { useEffect, useState, useRef, useMemo } from 'react';
import { useAuction } from '../hooks/useAuction';
import { useParams } from 'react-router-dom';
import { Globe, User, TrendingUp, Wallet, Trophy, Star, AlertTriangle, Users, Zap, CheckCircle, Activity, ArrowRightLeft } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Team, Player, AuctionStatus, ProjectorLayout } from '../types';
import { getEffectiveBasePrice } from '../utils';
import confetti from 'canvas-confetti';
import { SpinWheelBroadcastOverlay } from '../components/SpinWheelBroadcastOverlay';
import CategoryDraftBoard from '../components/DraftBoard/CategoryDraftBoard';
import { getDraftTheme } from '../utils/draftThemes';
import { playSoldSound, playUnsoldSoundTrack, mergeCustomAudioConfig } from '../utils/draftAudio';
import { MediaImage } from '../components/MediaImage';

interface DisplayState {
    player: Player | null;
    bid: number;
    bidder: Team | null;
    status: 'WAITING' | 'LIVE' | 'SOLD' | 'UNSOLD' | 'FINISHED';
}

const Marquee = React.memo(({ content, show, layout }: { content: string[], show: boolean, layout?: ProjectorLayout }) => {
    if (!show || content.length === 0) return null;
    let bgClass = "bg-black";
    let borderClass = "border-t-4 border-highlight";
    let iconColor = "text-highlight";

    if (layout === 'IPL') bgClass = "bg-slate-900";
    if (layout === 'MODERN') bgClass = "bg-zinc-950";
    if (layout === 'STANDARD') bgClass = "bg-gray-800";
    if (layout === 'ADVAYA') {
        bgClass = "bg-[#050505]";
        borderClass = "border-t-2 border-yellow-500 shadow-[0_-5px_20px_rgba(234,179,8,0.4)]";
        iconColor = "text-yellow-500 glow-text-gold";
    }
    if (layout === 'IPL_2027') {
        bgClass = "bg-[#001f66]";
        borderClass = "border-t-2 border-[#dce4f0] shadow-[0_-6px_25px_rgba(0,0,0,0.65)]";
        iconColor = "text-[#ff2e93]";
    }

    return (
          <div className={`fixed bottom-0 left-0 w-full ${bgClass} text-white py-2 overflow-hidden whitespace-nowrap z-50 shadow-2xl ${borderClass}`}>
              <div className="flex animate-marquee w-max will-change-transform">
                  <div className="flex shrink-0 items-center">
                    {content.map((text, i) => (
                        <span key={i} className="mx-8 font-bold text-2xl tracking-wide flex items-center uppercase">
                            <span className={`${iconColor} mr-3 text-xl`}>★</span> {text}
                        </span>
                    ))}
                  </div>
                  <div className="flex shrink-0 items-center">
                    {content.map((text, i) => (
                        <span key={`dup-${i}`} className="mx-8 font-bold text-2xl tracking-wide flex items-center uppercase">
                            <span className={`${iconColor} mr-3 text-xl`}>★</span> {text}
                        </span>
                    ))}
                  </div>
              </div>
              <style>{`
                  @keyframes marquee { 0% { transform: translateX(0); } 100% { transform: translateX(-50%); } }
                  .animate-marquee { animation: marquee 18s linear infinite; }
              `}</style>
          </div>
    );
});

const IplRotatingRings = () => (
    <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
        <motion.div 
            animate={{ rotate: 360 }}
            transition={{ duration: 120, repeat: Infinity, ease: "linear" }}
            className="absolute -top-[30%] -right-[20%] w-[100vw] h-[100vw] rounded-full border-[120px] border-blue-900/10"
        />
        <motion.div 
            animate={{ rotate: -360 }}
            transition={{ duration: 100, repeat: Infinity, ease: "linear" }}
            className="absolute -bottom-[30%] -left-[20%] w-[100vw] h-[100vw] rounded-full border-[120px] border-blue-900/10"
        />
        
        {/* Specific Ring clusters like IPL theme */}
        {[1, 2, 3].map(i => (
            <motion.div
                key={`ring-${i}`}
                animate={{ rotate: i * 120 }}
                className="absolute rounded-full border-[20px] border-blue-800/15"
                style={{
                    width: `${300 + i * 400}px`,
                    height: `${300 + i * 400}px`,
                    top: i === 1 ? '-10%' : i === 2 ? '60%' : '20%',
                    left: i === 1 ? '-5%' : i === 2 ? '70%' : '10%',
                }}
            >
                <div className="absolute top-[-10px] left-1/2 -translate-x-1/2 w-3 h-3 bg-white/30 rounded-full blur-sm"></div>
                <div className="absolute bottom-[-10px] left-1/2 -translate-x-1/2 w-3 h-3 bg-white/30 rounded-full blur-sm"></div>
                <div className="absolute left-[-10px] top-1/2 -translate-y-1/2 w-3 h-3 bg-white/30 rounded-full blur-sm"></div>
                <div className="absolute right-[-10px] top-1/2 -translate-y-1/2 w-3 h-3 bg-white/30 rounded-full blur-sm"></div>
            </motion.div>
        ))}
    </div>
);

const formatIpl2027Amount = (amount: number): string => {
    const val = Number(amount) || 0;
    if (val >= 10000000) return `₹ ${(val / 10000000).toFixed(2)} Cr`;
    if (val >= 100000) return `₹ ${(val / 100000).toFixed(val % 100000 === 0 ? 0 : 2)} L`;
    return `₹ ${val.toLocaleString()}`;
};

const IPL2027_TEXT_3D: React.CSSProperties = {
    textShadow: '0 2px 0 #1e293b, 0 4px 0 #091229, 0 6px 14px rgba(0, 0, 0, 0.85)',
};

const getFitTeamTextClass = (name: string, scale: 'lg' | 'md' | 'sm' = 'lg'): string => {
    const len = (name || '').trim().length;
    if (scale === 'lg') {
        if (len <= 14) return 'text-3xl md:text-4xl lg:text-5xl';
        if (len <= 22) return 'text-2xl md:text-3xl lg:text-4xl';
        if (len <= 32) return 'text-xl md:text-2xl lg:text-3xl';
        return 'text-lg md:text-xl lg:text-2xl';
    }
    if (scale === 'md') {
        if (len <= 14) return 'text-lg md:text-xl lg:text-2xl';
        if (len <= 22) return 'text-base md:text-lg lg:text-xl';
        return 'text-sm md:text-base lg:text-lg';
    }
    if (len <= 14) return 'text-xs md:text-sm';
    if (len <= 22) return 'text-[11px] md:text-xs';
    return 'text-[10px] md:text-[11px]';
};

const Ipl2027Backdrop = () => (
    <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none select-none bg-[#002b80]">
        {/* Solid Architectural Diagonal Broadcast Ribbons (No Gradients) */}
        <div className="absolute -inset-y-32 left-[14%] w-[26%] bg-[#00369e]/75 -rotate-[22deg]" />
        <div className="absolute -inset-y-32 left-[46%] w-[22%] bg-[#0044b5]/65 -rotate-[22deg]" />
        <div className="absolute -inset-y-32 right-[4%] w-[14%] bg-[#002266]/70 -rotate-[22deg]" />

        {/* Left Edge Concentric Solid Rings */}
        <div className="absolute -left-24 top-[22%] w-64 h-64 rounded-full border-[14px] border-[#00c8ff]/40">
            <div className="absolute inset-5 rounded-full border-[10px] border-[#001d5c] bg-[#002266]" />
            <div className="absolute inset-11 rounded-full border-[4px] border-[#d10066]/55" />
        </div>

        {/* Bottom-Right Subtle Ring Accent */}
        <div className="hidden md:block absolute right-20 top-[50%] w-12 h-12 rounded-full border-4 border-[#00d9ff]/40" />

        {/* Dotted Halftone Arcs matching IPL 2027 Broadcast Graphic */}
        <svg className="absolute inset-0 w-full h-full opacity-75" viewBox="0 0 1920 1080" preserveAspectRatio="none">
            <circle cx="1760" cy="40" r="310" fill="none" stroke="#00e5ff" strokeWidth="3.5" strokeDasharray="1 18" strokeLinecap="round" opacity="0.45" />
            <circle cx="1760" cy="40" r="355" fill="none" stroke="#dce4f0" strokeWidth="3" strokeDasharray="1 20" strokeLinecap="round" opacity="0.3" />
            <circle cx="1760" cy="40" r="400" fill="none" stroke="#00e5ff" strokeWidth="2.5" strokeDasharray="1 22" strokeLinecap="round" opacity="0.22" />

            <circle cx="1870" cy="1020" r="240" fill="none" stroke="#00e5ff" strokeWidth="5" strokeDasharray="1 22" strokeLinecap="round" opacity="0.55" />
            <circle cx="1870" cy="1020" r="295" fill="none" stroke="#dce4f0" strokeWidth="4" strokeDasharray="1 24" strokeLinecap="round" opacity="0.35" />
            <circle cx="1870" cy="1020" r="350" fill="none" stroke="#00e5ff" strokeWidth="3" strokeDasharray="1 26" strokeLinecap="round" opacity="0.22" />
        </svg>
    </div>
);

const Ipl2027Badge = ({
    logoUrl,
    sizeClass = 'w-24 h-24',
    innerPadding = 'p-2',
    alt = 'Tournament Logo',
}: {
    logoUrl?: string;
    sizeClass?: string;
    innerPadding?: string;
    alt?: string;
}) => (
    <div className={`relative ${sizeClass} shrink-0 flex items-center justify-center`}>
        {/* Animated Outer Dotted Ring */}
        <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 28, repeat: Infinity, ease: 'linear' }}
            className="absolute -inset-2 rounded-full border-2 border-dotted border-[#dce4f0]/85 pointer-events-none"
        />
        {/* Metallic Silver & Solid Magenta Outer Ring */}
        <div className="w-full h-full rounded-full p-[5px] bg-[#b80058] border-2 border-[#dce4f0] shadow-[0_6px_24px_rgba(0,0,0,0.65)]">
            {/* Solid Cyan Inner Ring */}
            <div className="w-full h-full rounded-full p-[4px] bg-[#00b8e6] border border-[#eef4fc]">
                <div className={`w-full h-full rounded-full bg-[#002875] border border-[#dce4f0] flex items-center justify-center overflow-hidden ${innerPadding}`}>
                    {logoUrl ? (
                        <MediaImage
                            src={logoUrl}
                            loading="eager"
                            className="w-full h-full object-contain drop-shadow-[0_2px_8px_rgba(0,0,0,0.6)]"
                            referrerPolicy="no-referrer"
                            alt={alt}
                            fallbackElement={<Trophy className="w-1/2 h-1/2 text-white" />}
                        />
                    ) : (
                        <Trophy className="w-1/2 h-1/2 text-white" />
                    )}
                </div>
            </div>
        </div>
    </div>
);

const ProjectorScreen: React.FC = () => {
  const { state, joinAuction, activeAuctionId, error } = useAuction();
  const { id: paramAuctionId } = useParams<{ id: string }>();
  const auctionId = paramAuctionId || activeAuctionId || localStorage.getItem('last_auction_id') || '';
  const [display, setDisplay] = useState<DisplayState>({ player: null, bid: 0, bidder: null, status: 'WAITING' });
  const [latestLog, setLatestLog] = useState<string>('');
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [currentSponsorIndex, setCurrentSponsorIndex] = useState(0);
  const loopInterval = state.sponsorConfig?.loopInterval || 5;
  const sponsorsLength = state.sponsors.length;

  useEffect(() => {
      if (sponsorsLength <= 1) return;
      const interval = setInterval(() => { setCurrentSponsorIndex(prev => (prev + 1) % sponsorsLength); }, loopInterval * 1000);
      return () => clearInterval(interval);
  }, [sponsorsLength, loopInterval]);

  const showProjectorTicker = state.sponsorConfig?.showTickerOnProjector !== undefined
      ? state.sponsorConfig.showTickerOnProjector
      : !!state.sponsorConfig?.showHighlights;

  const marqueeContent = useMemo(() => {
       const tName = state.tournamentName?.toUpperCase() || "TOURNAMENT";
       const items = ["WELCOME TO AUCTION"];
       if (tName) items.push(tName);
       if (showProjectorTicker) {
           const soldPlayers = state.teams.flatMap(t => t.players).sort((a, b) => (b.soldPrice || 0) - (a.soldPrice || 0));
           if (soldPlayers.length > 0) items.push(`RECORD BUY: ${soldPlayers[0].name.toUpperCase()} SOLD FOR ${soldPlayers[0].soldPrice} TO ${soldPlayers[0].soldTo?.toUpperCase()}`);
           const purseLeader = [...state.teams].sort((a,b) => b.budget - a.budget)[0];
           if (purseLeader) items.push(`HIGHEST PURSE: ${purseLeader.name.toUpperCase()} WITH ${purseLeader.budget.toLocaleString()}`);
       }
       if (state.sponsors.length > 0) {
           items.push("SPONSORS:");
           state.sponsors.forEach(s => { items.push(s.name.toUpperCase()); });
       }
       return items;
  }, [state.sponsors, state.tournamentName, showProjectorTicker, state.teams]);

    useEffect(() => {
        let bg = '#f3f4f6';
        if (state.projectorLayout === 'IPL') bg = '#020617';
        if (state.projectorLayout === 'IPL_2027') bg = '#00236b';
        if (state.projectorLayout === 'MODERN') bg = '#000000';
        if (state.projectorLayout === 'ADVAYA') bg = '#050505';
        document.body.style.backgroundColor = bg;
        document.documentElement.style.backgroundColor = bg;
    }, [state.projectorLayout]);

  useEffect(() => {
    if (auctionId) {
      joinAuction(auctionId);
      try { localStorage.setItem('last_auction_id', auctionId); } catch (_) {}
    }
  }, [auctionId]);

  const [showSoldOverlay, setShowSoldOverlay] = useState(false);
  const [soldAnimationPlayer, setSoldAnimationPlayer] = useState<{player: Player, bid: number, bidder: Team | null} | null>(null);
  const prevProjectorStatusRef = useRef<string | null>(null);
  const prevProjectorPlayerIdRef = useRef<string | number | null>(null);

  const customAudio = mergeCustomAudioConfig(state.customAudio, state.draftBoardState?.customAudio);
  const rawSoldSec = state.soldPopupDurationSeconds ?? state.draftBoardState?.soldPopupDurationSeconds;
  const soldPopupMs = rawSoldSec === 0 ? 0 : 3000;

  // Auto Mode (10s Player Sold hold -> cycle Purses, Top 5, Team Squads, Unsold every 10s)
  const autoSlides = useMemo(() => {
      const slides: { type: 'PURSES' | 'TOP_5' | 'SQUAD' | 'UNSOLD'; data?: any }[] = [
          { type: 'PURSES' },
          { type: 'TOP_5' },
          ...state.teams.map(t => ({ type: 'SQUAD' as const, data: { teamId: t.id } }))
      ];
      if (state.players.some(p => p.status === 'UNSOLD')) {
          slides.push({ type: 'UNSOLD' });
      }
      return slides;
  }, [state.teams, state.players]);

  const soldEnteredAtRef = useRef<number | null>(null);
  const [autoSlideIdx, setAutoSlideIdx] = useState<number | null>(null);

  useEffect(() => {
      if (display.status !== 'SOLD') {
          soldEnteredAtRef.current = null;
          setAutoSlideIdx(null);
          return;
      }

      if (!soldEnteredAtRef.current) {
          soldEnteredAtRef.current = Date.now();
      }

      const manualOverrideActive = Boolean(state.adminViewOverride && state.adminViewOverride.type !== 'NONE');
      if (!state.autoModeProjector || manualOverrideActive || state.fullscreenPhotoProjector || autoSlides.length === 0) {
          setAutoSlideIdx(null);
          return;
      }

      const baseSoldAt = (state.lastSoldAt && state.lastSoldAt > 0) ? state.lastSoldAt : soldEnteredAtRef.current;

      const updateSlide = () => {
          const elapsed = Date.now() - baseSoldAt;
          if (elapsed < 10000) {
              setAutoSlideIdx(null);
          } else {
              const nextIdx = Math.floor((elapsed - 10000) / 10000) % autoSlides.length;
              setAutoSlideIdx(nextIdx);
          }
      };

      updateSlide();
      const interval = setInterval(updateSlide, 500);
      return () => clearInterval(interval);
  }, [state.autoModeProjector, display.status, state.lastSoldAt, state.adminViewOverride, state.fullscreenPhotoProjector, autoSlides.length]);

  // When a new player is selected or auction is in progress, dismiss the sold overlay immediately
  useEffect(() => {
    if (state.status === AuctionStatus.InProgress || state.status === AuctionStatus.Paused) {
        setShowSoldOverlay(false);
        setSoldAnimationPlayer(null);
    }
  }, [state.currentPlayerId, state.status]);

  const soldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (state.auctionType === 'DRAFT_BOARD') return;
    const currentStatus = display.status;
    const currentPlayerId = display.player?.id ?? null;
    const isNewTransition =
        currentStatus !== prevProjectorStatusRef.current ||
        currentPlayerId !== prevProjectorPlayerIdRef.current;

    prevProjectorStatusRef.current = currentStatus;
    prevProjectorPlayerIdRef.current = currentPlayerId;

    if (currentStatus === 'UNSOLD' && isNewTransition) {
        if (soldTimerRef.current) {
            clearTimeout(soldTimerRef.current);
            soldTimerRef.current = null;
        }
        setShowSoldOverlay(false);
        playUnsoldSoundTrack(customAudio?.unsoldMusicUrl, 0.85);
        return;
    }

    if (currentStatus === 'SOLD' && display.player) {
        setSoldAnimationPlayer({ player: display.player, bid: display.bid, bidder: display.bidder });

        if (soldPopupMs <= 0) {
            if (isNewTransition) {
                playSoldSound(customAudio?.soldMusicUrl, 0.85);
            }
            setShowSoldOverlay(false);
            return;
        }

        if (isNewTransition) {
            playSoldSound(customAudio?.soldMusicUrl, 0.85);
            confetti({
                particleCount: 180,
                spread: 90,
                origin: { y: 0.65 }
            });
            setShowSoldOverlay(true);
            if (soldTimerRef.current) clearTimeout(soldTimerRef.current);
            soldTimerRef.current = setTimeout(() => {
                setShowSoldOverlay(false);
                soldTimerRef.current = null;
            }, soldPopupMs);
        }
        return;
    }

    if (currentStatus !== 'SOLD') {
        if (soldTimerRef.current) {
            clearTimeout(soldTimerRef.current);
            soldTimerRef.current = null;
        }
        setShowSoldOverlay(false);
    }
  }, [state.auctionType, display.status, display.player?.id, soldPopupMs, customAudio?.soldMusicUrl, customAudio?.unsoldMusicUrl]);

  useEffect(() => {
      return () => {
          if (soldTimerRef.current) clearTimeout(soldTimerRef.current);
      };
  }, []);

  useEffect(() => {
      const { currentPlayerId, players, currentBid, highestBidder, status, teams, auctionLog } = state;
      const currentPlayer = currentPlayerId ? players.find(p => String(p.id) === String(currentPlayerId)) : null;
      if (status === AuctionStatus.Finished) { setDisplay({ player: null, bid: 0, bidder: null, status: 'FINISHED' }); return; }
      if (auctionLog.length > 0) {
          const relevantLog = auctionLog.find(l => l.type === 'SOLD' || l.type === 'UNSOLD');
          if (relevantLog) setLatestLog(relevantLog.message);
      }
      if (currentPlayer) {
          if (timeoutRef.current) clearTimeout(timeoutRef.current);
          let derivedStatus: 'LIVE' | 'SOLD' | 'UNSOLD' | 'FINISHED' = 'LIVE';
          if (status === AuctionStatus.Sold) {
              derivedStatus = 'SOLD';
          } else if (status === AuctionStatus.Unsold) {
              derivedStatus = 'UNSOLD';
          } else if (status === AuctionStatus.InProgress || status === AuctionStatus.Paused) {
              // Whenever live bidding is active, the active lot is always LIVE
              derivedStatus = 'LIVE';
          } else if (currentPlayer.status === 'SOLD') {
              derivedStatus = 'SOLD';
          } else if (currentPlayer.status === 'UNSOLD') {
              derivedStatus = 'UNSOLD';
          }
          let resolvedBidder = highestBidder;
          const bidderIdCandidate = highestBidder?.id || state.highestBidderId;
          if (bidderIdCandidate || highestBidder?.name) {
              const liveMatch = teams.find(
                  t => (bidderIdCandidate && String(t.id) === String(bidderIdCandidate)) || (highestBidder?.name && t.name === highestBidder.name)
              );
              if (liveMatch) resolvedBidder = liveMatch;
          }
          if (derivedStatus === 'SOLD' && !resolvedBidder && currentPlayer.soldTo) {
             resolvedBidder = teams.find(t => t.name === currentPlayer.soldTo) || null;
          }
          const effectiveBase = getEffectiveBasePrice(currentPlayer, state.categories);
          setDisplay({ player: currentPlayer, bid: currentPlayer.soldPrice || currentBid || effectiveBase, bidder: resolvedBidder, status: derivedStatus });
      } else if (display.status !== 'WAITING' && display.status !== 'FINISHED') {
          timeoutRef.current = setTimeout(() => { setDisplay({ player: null, bid: 0, bidder: null, status: 'WAITING' }); }, 2000); 
      }
  }, [state]);

  const Header = () => {
    const layout = state.projectorLayout;
    
    if (layout === 'IPL') {
        const smLogo = state.systemLogoUrl || "/sm-sports-logo.png"; // Fallback or standard
        const tournamentLogo = state.auctionLogoUrl;
        
        return (
            <div className="h-32 bg-transparent flex items-center justify-between px-16 z-[60] shrink-0 relative">
                {/* Left: SM Sports Logo */}
                <div className="flex items-center gap-6 w-1/4">
                    <motion.div 
                        initial={{ x: -50, opacity: 0 }}
                        animate={{ x: 0, opacity: 1 }}
                        className="bg-transparent h-24 flex items-center justify-center"
                    >
                        <MediaImage src={smLogo} className="h-20 w-auto object-contain drop-shadow-[0_0_15px_rgba(255,255,255,0.5)]" referrerPolicy="no-referrer" alt="SM Sports Logo" />
                    </motion.div>
                </div>
                
                {/* Middle: Auction Name + Tournament Logo */}
                <div className="flex-1 flex flex-col items-center justify-center">
                    <div className="flex items-center gap-6">
                        {tournamentLogo && (
                            <motion.div
                                initial={{ scale: 0.5, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                className="bg-white p-2 rounded-xl shadow-2xl h-16 w-16 flex items-center justify-center border-2 border-blue-900"
                            >
                                <MediaImage src={tournamentLogo} className="h-full w-full object-contain" referrerPolicy="no-referrer" alt="Tournament Logo" />
                            </motion.div>
                        )}
                        <h1 className="text-6xl lg:text-7xl font-black uppercase tracking-tighter golden-text glow-text-gold italic drop-shadow-[0_0_30px_rgba(234,179,8,0.4)]">
                            {state.tournamentName || "LIVE AUCTION"}
                        </h1>
                    </div>
                </div>

                {/* Right: Sponsors pics */}
                <div className="w-1/4 flex justify-end py-4">
                    {state.sponsorConfig?.showOnProjector && state.sponsors.length > 0 ? (
                        <div className="h-20 bg-white/95 backdrop-blur rounded-2xl shadow-2xl p-2 flex items-center justify-center border-4 border-blue-900 min-w-40">
                            <MediaImage 
                              src={state.sponsors[currentSponsorIndex]?.imageUrl} 
                              className="max-h-full max-w-full object-contain" 
                              alt="Sponsor" 
                              referrerPolicy="no-referrer"
                              key={currentSponsorIndex}
                            />
                        </div>
                    ) : null}
                </div>
            </div>
        );
    }

    if (layout === 'IPL_2027') {
        const emblemLogo = state.auctionLogoUrl || state.systemLogoUrl || '/icon-192.png';
        const smSportsLogo = state.systemLogoUrl || '/icon-192.png';
        const rawSeason = String(state.season || '').trim();
        const seasonTagline = rawSeason
            ? (/season/i.test(rawSeason) ? rawSeason.toUpperCase() : `SEASON ${rawSeason.toUpperCase()}`)
            : '';

        return (
            <div className="h-32 md:h-36 lg:h-40 bg-transparent flex items-center justify-between px-8 lg:px-14 z-[60] shrink-0 relative pt-3">
                <div className="flex items-center gap-6 min-w-0 flex-1">
                    <Ipl2027Badge
                        logoUrl={emblemLogo}
                        sizeClass="w-24 h-24 md:w-28 md:h-28 lg:w-32 lg:h-32"
                        innerPadding="p-1.5"
                        alt="Tournament Logo"
                    />
                    <div className="min-w-0 flex-1 max-w-[62vw]">
                        <h1
                            style={IPL2027_TEXT_3D}
                            className="text-3xl md:text-5xl lg:text-[3.35rem] font-black uppercase tracking-tight text-white leading-none truncate"
                        >
                            {state.tournamentName || "LIVE AUCTION"}
                        </h1>
                        {seasonTagline && (
                            <p
                                style={IPL2027_TEXT_3D}
                                className="mt-1.5 text-sm md:text-lg lg:text-xl font-black uppercase tracking-[0.28em] text-[#00f0ff] leading-none truncate"
                            >
                                {seasonTagline}
                            </p>
                        )}
                        <div className="mt-2.5 h-[3px] w-full max-w-[820px] bg-[#00e5ff] rounded-full shadow-[0_2px_12px_rgba(0,229,255,0.65)]" />
                    </div>
                </div>

                <div className="shrink-0 ml-6 flex items-center gap-5">
                    {state.sponsorConfig?.showOnProjector && state.sponsors.length > 0 && (
                        <div className="h-20 lg:h-24 bg-white rounded-2xl shadow-xl p-2.5 flex items-center justify-center border-2 border-[#dce4f0] min-w-36">
                            <MediaImage
                                src={state.sponsors[currentSponsorIndex]?.imageUrl}
                                className="max-h-full max-w-full object-contain"
                                alt="Sponsor"
                                referrerPolicy="no-referrer"
                                key={currentSponsorIndex}
                            />
                        </div>
                    )}
                    {/* Top-Right Corner SM Sports Branding (Enlarged circular logo section) */}
                    <Ipl2027Badge
                        logoUrl={smSportsLogo}
                        sizeClass="w-28 h-28 md:w-32 md:h-32 lg:w-36 lg:h-36"
                        innerPadding="p-1.5"
                        alt="SM Sports"
                    />
                </div>
            </div>
        );
    }

    if (layout === 'ADVAYA') {
        return (
            <div className="h-32 bg-black border-b-2 border-yellow-500/50 flex items-center justify-between px-16 z-[60] shrink-0 relative overflow-hidden">
                {/* Stadium background overlay for depth */}
                <div className="absolute inset-0 stadium-bg opacity-30"></div>
                <div className="absolute inset-0 bg-gradient-to-b from-black via-transparent to-black"></div>
                
                <div className="flex items-center gap-6 w-1/4 relative z-10">
                    <div className="advaya-border-glow p-0.5 rounded-xl overflow-hidden shadow-2xl">
                        <div className="bg-black backdrop-blur-3xl px-6 py-2 rounded-xl flex items-center gap-3">
                            <Trophy className="w-8 h-8 text-yellow-500" />
                            <div className="flex flex-col">
                                <span className="text-white text-xl font-black italic tracking-tighter leading-none">{state.tournamentName || "LIVE AUCTION"}</span>
                                <span className="text-yellow-500 text-[8px] font-bold uppercase tracking-[0.3em] text-right">Live System</span>
                            </div>
                        </div>
                    </div>
                </div>
                
                <div className="flex-1 flex justify-center relative z-10 px-8">
                    <div className="bg-black/80 backdrop-blur-2xl px-12 py-4 rounded-[40px] border-2 border-yellow-500/30">
                        <h1 className="text-5xl lg:text-7xl font-black uppercase tracking-[0.15em] text-white drop-shadow-2xl text-center italic">
                            {state.tournamentName || "LIVE AUCTION"}
                        </h1>
                    </div>
                </div>

                <div className="w-1/4 flex justify-end relative z-10 h-full py-4">
                    {state.sponsors.length > 0 && (
                        <div className="h-full aspect-video bg-white/10 backdrop-blur-xl rounded-2xl border-2 border-yellow-500/20 p-2 flex items-center justify-center overflow-hidden shadow-2xl">
                            <MediaImage src={state.sponsors[currentSponsorIndex]?.imageUrl} className="max-h-full max-w-full object-contain" alt="Sponsor" />
                        </div>
                    )}
                </div>
            </div>
        );
    }

    return (
      <div className="h-32 bg-slate-950 border-b-2 border-yellow-500/50 flex items-center justify-between px-16 z-[60] shrink-0 relative overflow-hidden shadow-[0_10px_40px_rgba(0,0,0,0.8)]">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-slate-900 via-transparent to-transparent opacity-50"></div>
          
          {/* Left: SM Sports Logo */}
          {/* Header Logo */}
          <div className="flex items-center gap-6 w-1/4 relative z-10">
               {state.systemLogoUrl ? (
                  <div className="relative group">
                      <div className="absolute inset-0 bg-white/20 blur-xl rounded-full opacity-50 group-hover:opacity-100 transition-opacity"></div>
                      <MediaImage src={state.systemLogoUrl} className="h-20 w-auto object-contain drop-shadow-2xl relative z-10" alt="Left Logo" />
                  </div>
              ) : (
                  <div className="flex items-center gap-4 bg-gradient-to-br from-black/80 to-slate-900/80 backdrop-blur-xl px-8 py-3 rounded-2xl border border-white/10 shadow-2xl skew-x-[-12deg]">
                      <div className="transform skew-x-[12deg] flex items-center gap-3">
                          <Trophy className="w-10 h-10 text-yellow-500" />
                          <div className="flex flex-col">
                              <span className="text-white text-2xl font-black italic tracking-tighter leading-none uppercase">{state.tournamentName || "LIVE AUCTION"}</span>
                              <span className="text-yellow-500 text-[8px] font-bold uppercase tracking-[0.3em] mt-1 text-right">Live System</span>
                          </div>
                      </div>
                  </div>
              )}
          </div>
          
          {/* Middle: Auction Name */}
          <div className="flex-1 flex justify-center relative z-10 px-8">
              <div className="relative group">
                  <div className="absolute inset-[-20px] bg-yellow-500/10 blur-[40px] rounded-full group-hover:bg-yellow-500/20 transition-all duration-700"></div>
                  <div className="bg-black/60 backdrop-blur-xl px-12 py-4 rounded-[40px] border border-yellow-500/30 shadow-[0_0_50px_rgba(234,179,8,0.15)] relative overflow-hidden">
                      <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-yellow-500/50 to-transparent"></div>
                      <h1 className="text-4xl md:text-5xl lg:text-7xl font-black uppercase tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-white via-yellow-100 to-yellow-500 drop-shadow-[0_0_30px_rgba(234,179,8,0.6)] truncate max-w-[45vw] text-center italic">
                          {state.tournamentName || "LIVE AUCTION"}
                      </h1>
                  </div>
              </div>
          </div>

          {/* Right: Sponsors pics */}
          <div className="w-1/4 flex justify-end relative z-10 h-full py-4">
              {state.sponsorConfig?.showOnProjector && state.sponsors.length > 0 ? (
                  <div className="h-full aspect-video bg-white/90 backdrop-blur rounded-2xl shadow-2xl p-2.5 flex items-center justify-center overflow-hidden border-2 border-white/20 group hover:scale-105 transition-transform duration-500">
                      <MediaImage 
                        src={state.sponsors[currentSponsorIndex]?.imageUrl} 
                        className="max-h-full max-w-full object-contain transition-opacity duration-700 hover:scale-110" 
                        alt="Sponsor" 
                        key={currentSponsorIndex}
                      />
                  </div>
              ) : (
                  <div className="h-full aspect-video bg-slate-900/50 backdrop-blur rounded-2xl border border-white/5 flex items-center justify-center">
                       <Star className="text-yellow-500/20 w-10 h-10 animate-pulse" />
                  </div>
              )}
          </div>
      </div>
    );
  };

  // Loading state while fetching auction data from Firestore
  if (!state.tournamentName && state.players.length === 0 && state.teams.length === 0) {
      return (
          <div className="min-h-screen flex flex-col items-center justify-center bg-black text-white font-black uppercase tracking-widest">
              <div className="flex flex-col items-center gap-6 p-10 rounded-[2.5rem] bg-zinc-900/60 border border-amber-500/30 shadow-2xl">
                  <div className="w-16 h-16 border-4 border-amber-500 border-t-transparent rounded-full animate-spin"></div>
                  <div className="text-center">
                      <p className="text-2xl font-black text-white tracking-wider animate-pulse">Loading Projector Display...</p>
                      <p className="text-xs text-amber-400 tracking-widest mt-1 uppercase font-bold">{auctionId ? `Auction ID: ${auctionId}` : 'Connecting...'}</p>
                  </div>
                  <p className="text-[10px] text-zinc-500 tracking-[0.4em] uppercase">SM SPORTS BROADCAST SYSTEM</p>
              </div>
          </div>
      );
  }

  // CATEGORY DRAFT BOARD MODE: Show all players throughout the entire auction!
  if (state.auctionType === 'DRAFT_BOARD') {
      const themeConfig = getDraftTheme(state.draftBoardState?.broadcastTheme);
      return (
          <div className={`h-screen w-full relative flex flex-col overflow-hidden ${themeConfig.containerBg}`}>
              <CategoryDraftBoard isProjectorView={true} auctionId={auctionId} />
              <SpinWheelBroadcastOverlay target="PROJECTOR" />
          </div>
      );
  }

  // Fullscreen Current Bidding Player Picture Mode (Projector)
  const fsPlayer = (state.currentPlayerId ? state.players.find(p => String(p.id) === String(state.currentPlayerId)) : null) || display.player;
  if (state.fullscreenPhotoProjector && fsPlayer && display.status !== 'FINISHED') {
      const isIpl2027 = state.projectorLayout === 'IPL_2027';
      const fsBidder = display.bidder || (fsPlayer.soldTo ? state.teams.find(t => t.name === fsPlayer.soldTo) || null : null);
      const fsPrice = display.bid || fsPlayer.soldPrice || getEffectiveBasePrice(fsPlayer, state.categories);
      return (
          <div className={`h-screen w-full ${isIpl2027 ? 'bg-[#002266]' : 'bg-[#020617]'} text-white flex flex-col relative overflow-hidden font-sans select-none`}>
              {isIpl2027 ? <Ipl2027Backdrop /> : <div className="absolute inset-0 bg-[#050b1c]" />}
              <div className={`flex-1 relative z-10 flex items-center justify-center p-6 md:p-10 ${showProjectorTicker ? 'pb-20' : 'pb-10'} min-h-0`}>
                  <motion.div
                      key={`fs-proj-${fsPlayer.id}`}
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ duration: 0.35, ease: 'easeOut' }}
                      className={`relative w-full h-full max-w-[1680px] rounded-[2rem] overflow-hidden border-4 ${isIpl2027 ? 'border-[#dce4f0] bg-[#001540]' : 'border-cyan-400/50 bg-black/90'} shadow-[0_25px_90px_rgba(0,0,0,0.85)] flex items-center justify-center`}
                  >
                      <MediaImage
                          src={fsPlayer.photoUrl}
                          highRes
                          loading="eager"
                          className="w-full h-full object-contain"
                          referrerPolicy="no-referrer"
                          alt={fsPlayer.name}
                      />

                      {/* Subtle Top-Left Tournament Badge */}
                      {(state.auctionLogoUrl || state.tournamentName) && (
                          <div className={`absolute top-5 left-5 flex items-center gap-3 px-4 py-2 rounded-2xl border ${isIpl2027 ? 'bg-[#002875] border-[#dce4f0]' : 'bg-black/80 border-white/20'} shadow-xl`}>
                              {state.auctionLogoUrl && (
                                  <MediaImage src={state.auctionLogoUrl} className="w-9 h-9 object-contain rounded-lg bg-white p-0.5" alt="" referrerPolicy="no-referrer" />
                              )}
                              <span style={IPL2027_TEXT_3D} className="text-sm md:text-base font-black uppercase tracking-wider text-white">
                                  {state.tournamentName || 'LIVE AUCTION'}
                              </span>
                          </div>
                      )}

                      {/* Compact Bottom Player Info Plate */}
                      <div className={`absolute bottom-5 inset-x-6 rounded-2xl border-2 ${isIpl2027 ? 'bg-[#001d5c]/95 border-[#dce4f0]' : 'bg-slate-950/90 border-cyan-400/40'} px-6 py-3.5 flex items-center justify-between gap-6 shadow-2xl`}>
                          <div className="min-w-0">
                              <div className="flex items-center gap-2.5 mb-1">
                                  <span className={`${isIpl2027 ? 'bg-[#c4005c]' : 'bg-cyan-500 text-black'} px-3 py-0.5 rounded text-xs font-black uppercase tracking-widest`}>
                                      {fsPlayer.category || 'POOL'}
                                  </span>
                                  <span className="text-xs md:text-sm font-black uppercase tracking-wider text-cyan-200">
                                      {fsPlayer.role || fsPlayer.speciality || 'PLAYER'}
                                  </span>
                              </div>
                              <h2 style={IPL2027_TEXT_3D} className="text-2xl md:text-4xl lg:text-5xl font-black uppercase text-white tracking-tight truncate leading-none">
                                  {fsPlayer.name}
                              </h2>
                          </div>

                          <div className="flex items-center gap-6 shrink-0">
                              {fsBidder && (
                                  <div className="hidden md:flex items-center gap-3 bg-white/10 px-4 py-2 rounded-xl border border-white/20">
                                      {fsBidder.logoUrl && (
                                          <MediaImage src={fsBidder.logoUrl} className="w-9 h-9 rounded-full bg-white p-0.5 object-contain" alt={fsBidder.name} referrerPolicy="no-referrer" />
                                      )}
                                      <div className="text-right">
                                          <p className="text-[10px] font-black uppercase tracking-widest text-cyan-300">{display.status === 'SOLD' ? 'SOLD TO' : 'LEADING'}</p>
                                          <p className="text-lg font-black uppercase text-white leading-tight">{fsBidder.name}</p>
                                      </div>
                                  </div>
                              )}
                              <div className={`${isIpl2027 ? 'bg-[#c4005c] border-2 border-[#dce4f0]' : 'bg-emerald-600 border border-emerald-300'} px-6 py-2.5 rounded-xl text-right shadow-lg`}>
                                  <p className="text-[10px] font-black uppercase tracking-widest text-white/90">
                                      {display.status === 'SOLD' ? 'FINAL PRICE' : fsBidder ? 'CURRENT BID' : 'BASE PRICE'}
                                  </p>
                                  <p style={IPL2027_TEXT_3D} className="text-2xl md:text-4xl font-black text-white tabular-nums leading-none mt-0.5">
                                      {isIpl2027 ? formatIpl2027Amount(fsPrice) : `₹${fsPrice.toLocaleString()}`}
                                  </p>
                              </div>
                          </div>
                      </div>
                  </motion.div>
              </div>
              <Marquee show={showProjectorTicker} content={marqueeContent} layout={state.projectorLayout} />
              <SpinWheelBroadcastOverlay target="PROJECTOR" />
          </div>
      );
  }

  const effectiveOverride = (state.adminViewOverride && state.adminViewOverride.type !== 'NONE')
      ? state.adminViewOverride
      : (autoSlideIdx !== null && autoSlides[autoSlideIdx] ? autoSlides[autoSlideIdx] : null);

  if (effectiveOverride && effectiveOverride.type !== 'NONE') {
      const { type, data } = effectiveOverride;
      const RenderOverrideContainer = ({ children, title }: any) => {
          const isIpl = state.projectorLayout === 'IPL';
          const isIpl2027 = state.projectorLayout === 'IPL_2027';
          return (
          <div className={`h-screen w-full ${isIpl2027 ? 'bg-[#002b80]' : 'bg-[#020617]'} text-white flex flex-col relative overflow-hidden font-sans`}>
              {isIpl2027 ? <Ipl2027Backdrop /> : isIpl ? <IplRotatingRings /> : <div className="absolute inset-0 bg-[#080f24]"></div>}
              <Header />
              <div className={`flex-1 p-3 md:p-6 lg:p-8 ${showProjectorTicker ? 'pb-16 md:pb-16 lg:pb-16' : ''} flex flex-col overflow-hidden relative z-10 min-h-0`}>
                  {title ? (
                      <div className="mb-6 text-center animate-fade-in shrink-0">
                          <div className="inline-block relative">
                              <h1
                                  style={IPL2027_TEXT_3D}
                                  className={`text-5xl lg:text-7xl font-black uppercase tracking-tighter italic ${isIpl2027 ? 'text-white' : isIpl ? 'text-[#e2e8f0]' : 'text-[#facc15]'}`}
                              >
                                  {title}
                              </h1>
                              <div className={`mt-2 mx-auto w-full h-1.5 ${isIpl2027 ? 'bg-[#00e5ff]' : isIpl ? 'bg-[#3b82f6]' : 'bg-[#eab308]'} rounded-full`}></div>
                          </div>
                      </div>
                  ) : null}
                  <div className={`flex-1 overflow-hidden ${isIpl2027 ? 'bg-[#00236b] border-2 border-[#dce4f0]' : isIpl ? 'bg-[#0d1333] border-2 border-[#64748b]' : 'bg-[#0f172a] border-2 border-[#475569]'} rounded-[2.5rem] p-4 md:p-6 lg:p-7 shadow-[0_20px_70px_rgba(0,0,0,0.65)] relative flex flex-col animate-slide-up min-h-0`}>
                      {children}
                  </div>
              </div>
              <Marquee show={showProjectorTicker} content={marqueeContent} layout={state.projectorLayout} />
              <SpinWheelBroadcastOverlay target="PROJECTOR" />
          </div>
          );
      };
      if (type === 'SQUAD' && data?.teamId) {
          const team = state.teams.find(t => String(t.id) === String(data.teamId));
          if (team) return (
              <RenderOverrideContainer title={`Squad Overview`}>
                  <div className="h-full flex flex-col gap-8">
                      <div className="flex items-center justify-between bg-[#00338d] p-8 lg:p-10 rounded-[2.5rem] border-2 border-[#dce4f0]/80 shadow-2xl">
                          <div className="flex items-center gap-8">
                              <div className="relative">
                                  {team.logoUrl ? (
                                      <MediaImage src={team.logoUrl} className="w-40 h-40 lg:w-44 lg:h-44 rounded-[2rem] bg-white p-3 object-contain relative z-10 shadow-2xl border-2 border-[#dce4f0]" />
                                  ) : (
                                      <div className="w-40 h-40 lg:w-44 lg:h-44 rounded-[2rem] bg-[#0055cc] flex items-center justify-center text-7xl font-black relative z-10 border-4 border-[#dce4f0] shadow-2xl italic tracking-tighter">
                                          {team.name.charAt(0)}
                                      </div>
                                  )}
                              </div>
                              <div>
                                  <h2 style={IPL2027_TEXT_3D} className="text-4xl lg:text-6xl font-black text-white uppercase italic tracking-tighter mb-4">{team.name}</h2>
                                  <div className="flex gap-4">
                                      <div className="bg-[#001d5c] px-6 py-2 rounded-full border border-[#dce4f0]/40 text-slate-200 font-black uppercase text-xs tracking-widest">Team ID: {team.teamCode || 'N/A'}</div>
                                      <div className="bg-[#065f46] px-6 py-2 rounded-full border border-[#34d399]/60 text-white font-black uppercase text-xs tracking-widest">Active Status</div>
                                  </div>
                              </div>
                          </div>
                          <div className="flex gap-6">
                              <div className="bg-[#001d5c] p-6 lg:p-8 rounded-3xl border-2 border-[#cbd5e1]/40 text-center min-w-[180px] shadow-xl">
                                  <p className="text-cyan-200 text-xs font-black uppercase tracking-[0.2em] mb-2 font-mono">Total Roster</p>
                                  <span style={IPL2027_TEXT_3D} className="text-6xl font-black text-white italic tracking-tighter">{team.players.length}</span>
                              </div>
                              <div className="bg-[#b80054] p-6 lg:p-8 rounded-3xl border-2 border-[#dce4f0]/75 text-center min-w-[230px] shadow-xl">
                                  <p className="text-pink-100 text-xs font-black uppercase tracking-[0.2em] mb-2 font-mono">Available Purse</p>
                                  <span style={IPL2027_TEXT_3D} className="text-5xl lg:text-6xl font-black text-white italic tracking-tighter">₹{team.budget.toLocaleString()}</span>
                              </div>
                          </div>
                      </div>
                      
                      <div className="flex-1 overflow-y-auto grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 p-2 custom-scrollbar pr-4">
                          {team.players.map((p, i) => (
                              <div key={i} className="bg-[#003b9e] p-5 rounded-[1.75rem] flex items-center gap-5 border-2 border-[#cbd5e1]/45 shadow-xl group">
                                  {!(state.hidePlayerNumbers || state.draftBoardState?.hidePlayerNumbers) && (
                                      <div className="w-12 h-12 rounded-2xl bg-[#eab308] text-black flex items-center justify-center font-black text-lg shadow-lg border border-white/60 italic shrink-0">#{i+1}</div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                      <p style={IPL2027_TEXT_3D} className="font-black text-xl text-white uppercase italic tracking-tight whitespace-normal break-words leading-tight">{p.name}</p>
                                      <div className="flex items-center gap-3 mt-1.5">
                                          <span className="text-cyan-200 font-black text-xs uppercase tracking-widest">{p.role || p.speciality}</span>
                                          <div className="w-1.5 h-1.5 rounded-full bg-white/50"></div>
                                          <span className="text-[#4ade80] font-mono font-black text-sm">₹{p.soldPrice?.toLocaleString()}</span>
                                      </div>
                                  </div>
                              </div>
                          ))}
                          {team.players.length === 0 && (
                               <div className="col-span-full h-full flex flex-col items-center justify-center text-slate-400 italic uppercase tracking-[0.5em] gap-6">
                                    <Users className="w-32 h-32 opacity-20" />
                                    <p className="text-4xl font-black">Roster Empty</p>
                               </div>
                          )}
                      </div>
                  </div>
              </RenderOverrideContainer>
          );
      }
      if (type === 'PURSES') {
          const sortedTeams = [...state.teams].sort((a,b) => b.budget - a.budget);
          const isIpl = state.projectorLayout === 'IPL';
          const isIpl2027 = state.projectorLayout === 'IPL_2027';
          const maxSlots = state.maxPlayersPerTeam || 15;
          const numTeams = sortedTeams.length;

          if (isIpl2027) {
              const emblemLogo = state.auctionLogoUrl || state.systemLogoUrl || '/icon-192.png';
              const smSportsLogo = state.systemLogoUrl || '/icon-192.png';
              const isCompactRows = numTeams > 10;
              return (
                  <div className="h-screen w-full bg-[#002b80] text-white flex flex-col relative overflow-hidden font-sans select-none">
                      <Ipl2027Backdrop />

                      <div className={`flex-1 relative z-10 flex flex-col px-8 lg:px-14 pt-5 ${showProjectorTicker ? 'pb-16' : 'pb-6'} min-h-0`}>
                          {/* Top Title Header matching IPL 2027 Team Funds Infographic (Solid + 3D + SM Sports right logo) */}
                          <div className="flex items-center gap-5 mb-3 shrink-0">
                              <Ipl2027Badge logoUrl={emblemLogo} sizeClass="w-20 h-20 lg:w-24 lg:h-24" alt="Tournament Logo" />
                              <div className="min-w-0 flex-1">
                                  <h1 style={IPL2027_TEXT_3D} className="text-3xl md:text-4xl lg:text-5xl font-black uppercase tracking-tight text-white leading-none truncate">
                                      {state.tournamentName || "LIVE AUCTION"}
                                  </h1>
                                  <div className="flex items-center gap-4 mt-2">
                                      <span style={IPL2027_TEXT_3D} className="text-lg md:text-xl lg:text-2xl font-black uppercase tracking-wide text-[#00f0ff] shrink-0">
                                          PURSE REMAINING
                                      </span>
                                      <div className="h-[3px] flex-1 bg-[#00e5ff] rounded-full" />
                                  </div>
                              </div>
                              <div className="shrink-0 flex items-center gap-4">
                                  {state.sponsorConfig?.showOnProjector && state.sponsors.length > 0 && (
                                      <div className="h-16 bg-white rounded-2xl p-2 flex items-center justify-center border-2 border-[#dce4f0] min-w-32 shadow-xl">
                                          <MediaImage src={state.sponsors[currentSponsorIndex]?.imageUrl} className="max-h-full max-w-full object-contain" alt="Sponsor" referrerPolicy="no-referrer" />
                                      </div>
                                  )}
                                  <Ipl2027Badge logoUrl={smSportsLogo} sizeClass="w-20 h-20 lg:w-24 lg:h-24" alt="SM Sports" />
                              </div>
                          </div>

                          {/* Skewed Solid Magenta Header Bar */}
                          <div className="w-[95%] mx-auto shrink-0 mb-2">
                              <div
                                  className="p-[2px] bg-[#dce4f0] shadow-[0_6px_20px_rgba(0,0,0,0.5)]"
                                  style={{ clipPath: 'polygon(1.4% 0, 100% 0, 98.6% 100%, 0 100%)' }}
                              >
                                  <div
                                      className="bg-[#c4005c] grid grid-cols-[minmax(0,2.5fr)_minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(0,0.95fr)] items-center px-6 lg:px-8 py-2.5 lg:py-3"
                                      style={{ clipPath: 'polygon(1.4% 0, 100% 0, 98.6% 100%, 0 100%)' }}
                                  >
                                      <span style={IPL2027_TEXT_3D} className="text-2xl lg:text-3xl font-black uppercase tracking-tight text-white">TEAMS</span>
                                      <span style={IPL2027_TEXT_3D} className="text-xs lg:text-sm font-black uppercase leading-tight text-center text-white">FUNDS<br />REMAINING</span>
                                      <span style={IPL2027_TEXT_3D} className="text-xs lg:text-sm font-black uppercase leading-tight text-center text-white">SLOTS<br />LEFT</span>
                                      <span style={IPL2027_TEXT_3D} className="text-xs lg:text-sm font-black uppercase leading-tight text-center text-white">TOTAL<br />PLAYERS</span>
                                  </div>
                              </div>
                          </div>

                          {/* Full-Height Fit-to-Frame Data Table (Solid Colors, Full Team Names) */}
                          <div className="w-[93%] mx-auto flex-1 min-h-0 border-2 border-[#dce4f0] bg-[#002875] shadow-[0_20px_60px_rgba(0,0,0,0.65)] flex flex-col overflow-hidden">
                              {sortedTeams.map((team, idx) => {
                                  const slotsTaken = team.players?.length || 0;
                                  const slotsRemaining = Math.max(0, maxSlots - slotsTaken);
                                  return (
                                      <div
                                          key={team.id}
                                          className={`flex-1 min-h-0 grid grid-cols-[minmax(0,2.5fr)_minmax(0,1.25fr)_minmax(0,0.9fr)_minmax(0,0.95fr)] items-stretch border-b border-[#dce4f0]/55 last:border-b-0 ${idx % 2 === 0 ? 'bg-[#003b9e]' : 'bg-[#003085]'}`}
                                      >
                                          <div className="flex items-center gap-3.5 px-5 lg:px-7 min-w-0">
                                              {team.logoUrl ? (
                                                  <div className={`${isCompactRows ? 'w-7 h-7' : 'w-9 h-9 lg:w-10 lg:h-10'} rounded-full bg-white p-0.5 shrink-0 flex items-center justify-center shadow border border-[#dce4f0]`}>
                                                      <MediaImage src={team.logoUrl} className="w-full h-full object-contain rounded-full" alt={team.name} referrerPolicy="no-referrer" />
                                                  </div>
                                              ) : (
                                                  <div className={`${isCompactRows ? 'w-7 h-7 text-xs' : 'w-9 h-9 lg:w-10 lg:h-10 text-sm'} rounded-full bg-[#0066ff] border border-white shrink-0 flex items-center justify-center font-black text-white`}>
                                                      {team.name.charAt(0)}
                                                  </div>
                                              )}
                                              <span
                                                  style={IPL2027_TEXT_3D}
                                                  className={`${isCompactRows ? 'text-sm lg:text-lg' : getFitTeamTextClass(team.name, 'md')} font-black uppercase tracking-tight text-white whitespace-normal break-words leading-tight`}
                                              >
                                                  {team.name}
                                              </span>
                                          </div>

                                          <div className="bg-[#b80054] border-l border-[#dce4f0]/60 flex items-center justify-center px-2">
                                              <span style={IPL2027_TEXT_3D} className={`${isCompactRows ? 'text-base lg:text-xl' : 'text-xl md:text-2xl lg:text-3xl'} font-black text-white tabular-nums tracking-tight whitespace-nowrap`}>
                                                  {formatIpl2027Amount(team.budget)}
                                              </span>
                                          </div>

                                          <div className="bg-[#0055c4] border-l border-[#dce4f0]/60 flex items-center justify-center px-2">
                                              <span style={IPL2027_TEXT_3D} className={`${isCompactRows ? 'text-base lg:text-xl' : 'text-xl md:text-2xl lg:text-3xl'} font-black text-white tabular-nums`}>
                                                  {slotsRemaining}
                                              </span>
                                          </div>

                                          <div className="bg-[#b80054] border-l border-[#dce4f0]/60 flex items-center justify-center px-2">
                                              <span style={IPL2027_TEXT_3D} className={`${isCompactRows ? 'text-base lg:text-xl' : 'text-xl md:text-2xl lg:text-3xl'} font-black text-white tabular-nums`}>
                                                  {slotsTaken}
                                              </span>
                                          </div>
                                      </div>
                                  );
                              })}
                          </div>

                          {/* Bottom Beveled Solid Magenta Footer Bar */}
                          <div className="w-[95%] mx-auto mt-3 shrink-0">
                              <div
                                  className="p-[2px] bg-[#dce4f0] shadow-[0_6px_22px_rgba(0,0,0,0.5)]"
                                  style={{ clipPath: 'polygon(1.6% 0, 98.4% 0, 100% 100%, 0 100%)' }}
                              >
                                  <div
                                      className="bg-[#b80054] px-8 lg:px-12 py-2.5 flex items-center justify-between text-base md:text-xl lg:text-2xl font-black uppercase tracking-wide text-white"
                                      style={{ clipPath: 'polygon(1.6% 0, 98.4% 0, 100% 100%, 0 100%)', ...IPL2027_TEXT_3D }}
                                  >
                                      <span>SQUAD LIMIT: UP TO {maxSlots} PLAYERS</span>
                                      <span>ACTIVE FRANCHISES: {numTeams}</span>
                                  </div>
                              </div>
                          </div>
                      </div>

                      <Marquee show={showProjectorTicker} content={marqueeContent} layout={state.projectorLayout} />
                      <SpinWheelBroadcastOverlay target="PROJECTOR" />
                  </div>
              );
          }

          // Responsive fit-to-screen grid:
          // Determines optimal column and row layout so 100% of teams fit on screen without scrolling
          let gridCols = 'grid-cols-2 md:grid-cols-4';
          if (numTeams <= 4) gridCols = 'grid-cols-2 lg:grid-cols-4';
          else if (numTeams <= 6) gridCols = 'grid-cols-2 md:grid-cols-3';
          else if (numTeams <= 8) gridCols = 'grid-cols-2 md:grid-cols-4';
          else if (numTeams <= 10) gridCols = 'grid-cols-2 md:grid-cols-5';
          else gridCols = 'grid-cols-3 lg:grid-cols-6';

          // Dynamic responsive typography based on team count to utilize available device size
          const nameFontSize = numTeams <= 4 
              ? 'text-2xl md:text-3xl lg:text-4xl 2xl:text-5xl' 
              : numTeams <= 6
              ? 'text-xl md:text-2xl lg:text-3xl 2xl:text-4xl'
              : numTeams <= 8 
              ? 'text-lg md:text-xl lg:text-2xl 2xl:text-3xl' 
              : 'text-base md:text-lg lg:text-xl 2xl:text-2xl';

          const purseFontSize = numTeams <= 4 
              ? 'text-4xl md:text-5xl lg:text-7xl 2xl:text-8xl' 
              : numTeams <= 6
              ? 'text-3xl md:text-4xl lg:text-6xl 2xl:text-7xl'
              : numTeams <= 8 
              ? 'text-2xl md:text-4xl lg:text-5xl 2xl:text-6xl' 
              : 'text-xl md:text-3xl lg:text-4xl 2xl:text-5xl';

          const logoSize = numTeams <= 4 
              ? 'w-16 h-16 md:w-20 md:h-20 lg:w-24 lg:h-24' 
              : numTeams <= 8 
              ? 'w-12 h-12 md:w-16 md:h-16 lg:w-20 lg:h-20' 
              : 'w-10 h-10 md:w-12 md:h-12 lg:w-14 lg:h-14';

          const rankSize = numTeams <= 4 
              ? 'w-10 h-10 md:w-12 md:h-12 text-sm md:text-base' 
              : numTeams <= 8 
              ? 'w-8 h-8 md:w-10 md:h-10 text-xs md:text-sm' 
              : 'w-7 h-7 text-xs';

          return (
              <RenderOverrideContainer title="">
                  <div className="h-full flex flex-col overflow-hidden min-h-0">
                      {/* Compact Header for fit-to-screen */}
                      <div className="flex items-center justify-between mb-3 pb-2 border-b border-white/10 shrink-0">
                          <div className="flex items-center gap-4">
                              <div className={`p-2 rounded-2xl h-14 w-14 flex items-center justify-center border-2 ${
                                  isIpl ? 'bg-blue-950/80 border-blue-400/50 shadow-[0_0_20px_rgba(59,130,246,0.5)]' : 'bg-slate-900 border-yellow-500/50 shadow-lg'
                              }`}>
                                  {state.auctionLogoUrl || state.systemLogoUrl ? (
                                      <MediaImage src={state.auctionLogoUrl || state.systemLogoUrl} className="max-h-full max-w-full object-contain" referrerPolicy="no-referrer" />
                                  ) : (
                                      <Trophy className={`w-8 h-8 ${isIpl ? 'text-yellow-400' : 'text-amber-400'}`} />
                                  )}
                              </div>
                              <div>
                                  <h2 className="text-3xl lg:text-4xl font-black italic tracking-tight text-white uppercase leading-none drop-shadow-md">
                                      {state.tournamentName || "LIVE AUCTION"}
                                  </h2>
                                  <p className={`text-xs font-black uppercase tracking-[0.3em] mt-1 ${isIpl ? 'text-blue-400' : 'text-amber-400'}`}>
                                      TEAM PURSES & SQUAD REMAINING • {numTeams} TEAMS
                                  </p>
                              </div>
                          </div>

                          <div className="flex items-center gap-3">
                              <div className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2">
                                  <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shadow-[0_0_10px_rgba(52,211,153,1)]"></div>
                                  <span className="text-[11px] font-black uppercase tracking-widest text-emerald-300">LIVE SYNC</span>
                              </div>
                              <div className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-right">
                                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Max Squad Size</span>
                                  <span className="text-xs font-black text-white">{maxSlots} Players / Team</span>
                              </div>
                          </div>
                      </div>

                      {/* Fit-to-screen Cards Grid */}
                      <div className={`flex-1 grid ${gridCols} gap-3 md:gap-4 lg:gap-5 overflow-hidden min-h-0`}>
                          {sortedTeams.map((team, idx) => {
                              const slotsTaken = team.players?.length || 0;
                              const slotsRemaining = Math.max(0, maxSlots - slotsTaken);
                              const progressPct = Math.min(100, Math.round((slotsTaken / maxSlots) * 100));
                              const isTop1 = idx === 0;
                              const isTop2 = idx === 1;
                              const isTop3 = idx === 2;

                              return (
                                  <div 
                                      key={team.id}
                                      className={`rounded-2xl md:rounded-3xl border-2 flex flex-col justify-between p-4 md:p-5 lg:p-6 transition-all shadow-2xl relative overflow-hidden h-full ${
                                          isIpl 
                                              ? (isTop1 
                                                  ? 'bg-[#172554] border-[#facc15] shadow-[0_0_40px_rgba(250,204,21,0.3)]' 
                                                  : 'bg-[#0b1335] border-[#3b82f6]/60 shadow-lg') 
                                              : (isTop1 
                                                  ? 'bg-[#1e1b18] border-[#fbbf24] shadow-[0_0_40px_rgba(251,191,36,0.3)]' 
                                                  : 'bg-[#0f172a] border-[#64748b]/60 shadow-lg')
                                      }`}
                                  >
                                      {/* Top: Rank + Team Logo + Name */}
                                      <div className="flex items-center gap-3.5">
                                          {/* Rank Badge */}
                                          <div className={`${rankSize} rounded-xl flex items-center justify-center font-black shrink-0 italic shadow-md border ${
                                              isTop1 
                                                  ? 'bg-[#eab308] text-black border-[#fef08a]' 
                                                  : isTop2 
                                                  ? 'bg-[#e2e8f0] text-black border-white' 
                                                  : isTop3 
                                                  ? 'bg-[#d97706] text-white border-[#fed7aa]' 
                                                  : 'bg-[#1e293b] text-slate-300 border-white/20'
                                          }`}>
                                              #{idx + 1}
                                          </div>

                                          {/* Team Logo */}
                                          <div className={`${logoSize} rounded-2xl bg-white p-1.5 flex items-center justify-center shrink-0 shadow-lg border-2 border-[#dce4f0] overflow-hidden`}>
                                              {team.logoUrl ? (
                                                  <MediaImage src={team.logoUrl} alt={team.name} className="w-full h-full object-contain" referrerPolicy="no-referrer" />
                                              ) : (
                                                  <span className="font-black text-slate-900 text-xl lg:text-2xl">{team.name.charAt(0)}</span>
                                              )}
                                          </div>

                                          {/* Full Team Name & Code */}
                                          <div className="min-w-0 flex-1">
                                              <h3 className={`font-black ${nameFontSize} uppercase tracking-tight text-white whitespace-normal break-words leading-tight drop-shadow-md`}>
                                                  {team.name}
                                              </h3>
                                              <p className="text-xs md:text-sm font-bold text-slate-300/80 uppercase tracking-widest mt-0.5">
                                                  {team.shortName || team.teamCode || `Team ${idx + 1}`}
                                              </p>
                                          </div>
                                      </div>

                                      {/* Center: Big Purse Remaining Display */}
                                      <div className="my-auto py-2.5">
                                          <span className={`text-xs md:text-sm font-black uppercase tracking-[0.25em] block mb-1 drop-shadow-sm ${
                                              isIpl ? 'text-blue-300' : 'text-amber-400'
                                          }`}>
                                              PURSE REMAINING
                                          </span>
                                          <div className="flex items-baseline gap-2.5 flex-wrap">
                                              <span className={`font-mono font-black ${purseFontSize} italic tracking-tight leading-none drop-shadow-[0_4px_15px_rgba(0,0,0,0.8)] tabular-nums ${
                                                  isIpl ? 'text-yellow-400' : 'text-emerald-400'
                                              }`}>
                                                  ₹ {team.budget.toLocaleString()}
                                              </span>
                                              {team.budget >= 10000000 ? (
                                                  <span className="text-sm md:text-base lg:text-lg font-black text-slate-200 font-mono bg-[#1e293b] px-2 py-0.5 rounded-lg border border-white/15">
                                                      {(team.budget / 10000000).toFixed(2)} Cr
                                                  </span>
                                              ) : team.budget >= 100000 ? (
                                                  <span className="text-sm md:text-base lg:text-lg font-black text-slate-200 font-mono bg-[#1e293b] px-2 py-0.5 rounded-lg border border-white/15">
                                                      {(team.budget / 100000).toFixed(2)} L
                                                  </span>
                                              ) : null}
                                          </div>
                                      </div>

                                      {/* Bottom: Squad Slots Progress Bar */}
                                      <div className="pt-2.5 border-t border-white/15">
                                          <div className="flex items-center justify-between text-xs font-black uppercase tracking-wider mb-2">
                                              <span className="text-slate-200 flex items-center gap-1.5 font-bold">
                                                  <Users className="w-3.5 h-3.5 text-blue-400" /> Signed: <b className="text-white">{slotsTaken}</b>
                                              </span>
                                              <span className={`px-2.5 py-1 rounded-lg font-mono font-black text-xs border ${
                                                  slotsRemaining > 0 
                                                      ? (isIpl ? 'bg-[#1d4ed8] text-white border-blue-300/60' : 'bg-[#047857] text-white border-emerald-400/60')
                                                      : 'bg-[#b91c1c] text-white border-red-400/60'
                                              }`}>
                                                  {slotsRemaining} Slots Left
                                              </span>
                                          </div>
                                          
                                          <div className="w-full bg-[#020617] rounded-full h-2.5 overflow-hidden p-0.5 border border-white/15">
                                              <div 
                                                  className={`h-full rounded-full transition-all duration-500 ${
                                                      isIpl ? 'bg-[#facc15]' : 'bg-[#10b981]'
                                                  }`}
                                                  style={{ width: `${progressPct}%` }}
                                              />
                                          </div>
                                      </div>
                                  </div>
                              );
                          })}
                      </div>
                  </div>
              </RenderOverrideContainer>
          );
      }
      if (type === 'TOP_5') {
          const soldPlayers = state.teams.flatMap(t => t.players.map(p => ({ ...p, soldToTeam: t })))
              .sort((a, b) => (Number(b.soldPrice) || 0) - (Number(a.soldPrice) || 0))
              .slice(0, 5);
          const isIpl2027 = state.projectorLayout === 'IPL_2027';
          return (
              <RenderOverrideContainer title="Top 5 Tournament Deals">
                  <div className="h-full p-2 lg:p-4 space-y-4 overflow-y-auto custom-scrollbar">
                      {soldPlayers.map((p, i) => (
                          <div key={i} className={`flex items-center justify-between ${isIpl2027 ? 'bg-[#003b9e] border-2 border-[#dce4f0]' : 'bg-[#0f172a] border-2 border-[#eab308]/40'} p-5 lg:p-7 rounded-[2rem] animate-slide-up shadow-2xl relative overflow-hidden`} style={{ animationDelay: `${i * 100}ms` }}>
                              <div className="flex items-center gap-6 lg:gap-10 relative z-10 min-w-0 flex-1">
                                  <span style={IPL2027_TEXT_3D} className={`text-5xl lg:text-7xl font-black italic w-20 lg:w-24 text-center shrink-0 ${i === 0 ? 'text-[#facc15]' : 'text-slate-300'}`}>
                                      #{i + 1}
                                  </span>
                                  <div className="flex items-center gap-6 min-w-0 flex-1">
                                      <MediaImage src={p.photoUrl} className="w-24 h-24 lg:w-28 lg:h-28 rounded-[1.5rem] object-cover object-top border-4 border-[#dce4f0] shadow-2xl shrink-0" alt={p.name} />
                                      <div className="min-w-0 flex-1">
                                          <h2 style={IPL2027_TEXT_3D} className="text-3xl lg:text-5xl font-black text-white uppercase italic tracking-tighter mb-2 leading-tight whitespace-normal break-words">{p.name}</h2>
                                          <div className="flex items-center gap-3 flex-wrap">
                                              <span className="bg-[#c4005c] text-white px-4 py-1 rounded-lg text-xs font-black uppercase tracking-widest border border-[#dce4f0]/60 shadow-lg">{p.role || p.speciality}</span>
                                              <span className="text-cyan-200 font-bold uppercase tracking-widest text-xs italic">{p.category}</span>
                                          </div>
                                      </div>
                                  </div>
                              </div>
                              <div className="flex items-center gap-8 lg:gap-12 relative z-10 shrink-0 ml-4">
                                  <div className="text-right max-w-[260px]">
                                      <p className="text-[10px] text-cyan-200 uppercase font-black tracking-[0.3em] mb-1.5 font-mono">Acquired By</p>
                                      <div className="flex items-center gap-4 justify-end">
                                          <p style={IPL2027_TEXT_3D} className="text-xl lg:text-2xl font-black text-white uppercase italic tracking-tight leading-tight whitespace-normal break-words text-right">{p.soldToTeam.name}</p>
                                          {p.soldToTeam.logoUrl && <MediaImage src={p.soldToTeam.logoUrl} className="w-12 h-12 object-contain bg-white rounded-full p-1 border border-[#dce4f0] shrink-0" />}
                                      </div>
                                  </div>
                                  <div className={`${isIpl2027 ? 'bg-[#b80054] text-white border-2 border-[#dce4f0]' : 'bg-[#eab308] text-black border-2 border-white'} px-8 py-4 rounded-[1.5rem] font-black text-4xl lg:text-5xl shadow-xl italic tracking-tighter tabular-nums shrink-0`} style={isIpl2027 ? IPL2027_TEXT_3D : undefined}>
                                      {isIpl2027 ? formatIpl2027Amount(p.soldPrice || 0) : `₹${p.soldPrice?.toLocaleString()}`}
                                  </div>
                              </div>
                          </div>
                      ))}
                      {soldPlayers.length === 0 && (
                          <div className="h-full flex flex-col items-center justify-center text-slate-400 italic uppercase tracking-[0.5em] gap-8">
                              <Trophy className="w-40 h-40 opacity-20 animate-bounce" />
                              <p className="text-4xl font-black">Waiting for major signings...</p>
                          </div>
                      )}
                  </div>
              </RenderOverrideContainer>
          );
      }
      if (type === 'UNSOLD') {
          const unsoldPlayers = state.players.filter(p => p.status === 'UNSOLD');
          return (
            <RenderOverrideContainer title="Unsold Player Pool">
                <div className="h-full overflow-y-auto p-4 custom-scrollbar pr-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-8">
                        {unsoldPlayers.map((p, i) => (
                            <div key={i} className="bg-[#00338d] border-2 border-[#dce4f0]/60 rounded-3xl overflow-hidden shadow-2xl transition-all group">
                                <div className="h-72 relative bg-[#001d5c]">
                                    <MediaImage src={p.photoUrl} className="w-full h-full object-cover object-top" alt={p.name} />
                                    <div className="absolute top-4 left-4 bg-[#dc2626] text-white px-4 py-1 rounded-lg text-[10px] font-black uppercase tracking-[0.2em] shadow-lg border border-white/60">UNSOLD</div>
                                </div>
                                <div className="p-6">
                                    <h3 style={IPL2027_TEXT_3D} className="text-2xl font-black text-white uppercase italic tracking-tighter mb-2 truncate">{p.name}</h3>
                                    <div className="flex justify-between items-center bg-[#001d5c] p-3 rounded-xl border border-[#dce4f0]/40">
                                        <div>
                                            <p className="text-cyan-200 text-[8px] font-black uppercase tracking-widest mb-1">Base Price</p>
                                            <p className="text-[#facc15] font-black font-mono">₹{getEffectiveBasePrice(p, state.categories).toLocaleString()}</p>
                                        </div>
                                        <div className="text-right">
                                            <p className="text-cyan-200 text-[8px] font-black uppercase tracking-widest mb-1">Role</p>
                                            <p className="text-white text-xs font-bold uppercase">{p.role || p.speciality}</p>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                    {unsoldPlayers.length === 0 && (
                         <div className="h-full flex flex-col items-center justify-center text-slate-400 italic uppercase tracking-[0.5em] gap-8">
                            <CheckCircle className="w-40 h-40 opacity-20" />
                            <p className="text-4xl font-black">No Unsold Players</p>
                       </div>
                    )}
                </div>
            </RenderOverrideContainer>
          );
      }
      if (type === 'TRADING') {
          return (
              <RenderOverrideContainer title="Live Trading Activity">
                  <div className="h-full flex flex-col pt-4">
                      <div className="flex-1 flex flex-col items-center justify-center text-center space-y-10 group">
                          <motion.div 
                            animate={{ rotateY: 360 }}
                            transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
                            className="bg-[#f59e0b] p-12 rounded-[3.5rem] shadow-[0_0_80px_rgba(245,158,11,0.3)] border-4 border-[#dce4f0]"
                          >
                              <ArrowRightLeft className="w-48 h-48 text-black" />
                          </motion.div>
                          <div className="space-y-4">
                              <h2 style={IPL2027_TEXT_3D} className="text-8xl font-black italic text-white uppercase tracking-tighter">Transfer Market Open</h2>
                              <p className="text-2xl font-bold text-[#f59e0b] uppercase tracking-[0.5em] animate-pulse">Deals in progress...</p>
                          </div>
                          
                          <div className="grid grid-cols-3 gap-10 w-full max-w-6xl mt-12">
                              <div className="bg-[#00338d] p-8 rounded-[2rem] border-2 border-[#dce4f0]/50 text-center">
                                  <Users className="w-12 h-12 text-blue-300 mx-auto mb-4" />
                                  <p className="text-sm font-black text-cyan-200 uppercase tracking-widest mb-1">Player Swaps</p>
                                  <p className="text-white text-xs font-bold uppercase opacity-75">Team to Team</p>
                              </div>
                              <div className="bg-[#00338d] p-8 rounded-[2rem] border-2 border-[#dce4f0]/50 text-center">
                                  <Wallet className="w-12 h-12 text-emerald-300 mx-auto mb-4" />
                                  <p className="text-sm font-black text-cyan-200 uppercase tracking-widest mb-1">Cash Trades</p>
                                  <p className="text-white text-xs font-bold uppercase opacity-75">Purse Transfers</p>
                              </div>
                              <div className="bg-[#00338d] p-8 rounded-[2rem] border-2 border-[#dce4f0]/50 text-center">
                                  <TrendingUp className="w-12 h-12 text-white mx-auto mb-4" />
                                  <p className="text-sm font-black text-cyan-200 uppercase tracking-widest mb-1">Real-time Updates</p>
                                  <p className="text-white text-xs font-bold uppercase opacity-75">Instant Sync</p>
                              </div>
                          </div>
                      </div>
                  </div>
              </RenderOverrideContainer>
          );
      }
  }

  if (display.status === 'FINISHED') {
    const isIpl2027 = state.projectorLayout === 'IPL_2027';
    return (
    <div className={`h-screen w-full ${isIpl2027 ? 'bg-[#002b80]' : 'bg-slate-900'} text-white flex flex-col relative overflow-hidden font-sans`}>
      {isIpl2027 ? <Ipl2027Backdrop /> : <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-20"></div>}
      <Header />
      <div className="flex-1 flex flex-col items-center justify-center p-8 z-10 animate-slide-up">
        <div className="text-center">
          <h1 style={IPL2027_TEXT_3D} className={`text-5xl lg:text-9xl font-black tracking-widest uppercase ${isIpl2027 ? 'text-white' : 'text-yellow-400'}`}>AUCTION COMPLETED</h1>
          <div className={`h-2.5 w-80 mx-auto mt-10 rounded-full ${isIpl2027 ? 'bg-[#00e5ff]' : 'bg-yellow-500'}`}></div>
          <p style={IPL2027_TEXT_3D} className={`text-2xl lg:text-4xl uppercase tracking-[0.6em] font-bold mt-12 animate-pulse ${isIpl2027 ? 'text-[#00f0ff]' : 'text-gray-400'}`}>Thank You For Watching</p>
        </div>
      </div>
      <Marquee show={showProjectorTicker} content={marqueeContent} layout={state.projectorLayout} />
      <SpinWheelBroadcastOverlay target="PROJECTOR" />
    </div>
    );
  }

  if (display.status === 'WAITING' || !display.player) {
    const tName = state.tournamentName || "LIVE AUCTION";
    const tLogo = state.auctionLogoUrl || state.systemLogoUrl;
    const isIpl2027 = state.projectorLayout === 'IPL_2027';

    return (
      <div className={`h-screen w-full flex flex-col relative overflow-hidden ${isIpl2027 ? 'bg-[#002b80]' : state.projectorLayout === 'IPL' ? 'bg-[#020617]' : 'bg-gray-100'}`}>
        {isIpl2027 && <Ipl2027Backdrop />}
        <Header />
        <div className="flex-1 flex flex-col items-center justify-center p-10 z-10">
          <motion.div 
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className={`p-14 lg:p-20 rounded-[4rem] text-center border-4 relative overflow-hidden ${isIpl2027 ? 'bg-[#002266] border-[#dce4f0] shadow-[0_20px_70px_rgba(0,0,0,0.7)]' : state.projectorLayout === 'IPL' ? 'bg-slate-900 border-yellow-500/40 shadow-[0_0_80px_rgba(59,130,246,0.3)]' : 'bg-white border-gray-200 shadow-2xl'}`}
          >
            {isIpl2027 ? (
              <div className="flex justify-center mb-8">
                <Ipl2027Badge logoUrl={tLogo} sizeClass="w-36 h-36" />
              </div>
            ) : tLogo ? (
              <motion.img 
                initial={{ y: -20, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                src={tLogo} 
                className="h-32 w-auto mx-auto mb-10 object-contain drop-shadow-[0_0_20px_rgba(255,255,255,0.3)]" 
                referrerPolicy="no-referrer"
              />
            ) : null}
            
            <h1 style={isIpl2027 ? IPL2027_TEXT_3D : undefined} className={`text-6xl lg:text-8xl font-black tracking-tighter mb-8 uppercase ${isIpl2027 ? 'text-white' : state.projectorLayout === 'IPL' ? 'italic golden-text glow-text-gold' : 'italic text-gray-900'}`}>
              {tName}
            </h1>
            
            <div className="flex flex-col items-center gap-4">
               <div className={`h-1.5 w-64 rounded-full mb-4 ${isIpl2027 ? 'bg-[#c4005c] border border-[#dce4f0]' : state.projectorLayout === 'IPL' ? 'bg-yellow-500' : 'bg-gray-900'}`}></div>
               <p style={isIpl2027 ? IPL2027_TEXT_3D : undefined} className={`${isIpl2027 ? 'text-[#00f0ff]' : state.projectorLayout === 'IPL' ? 'text-blue-400' : 'text-gray-500'} text-3xl animate-pulse font-black tracking-[0.2em] uppercase`}>
                 {state.status === AuctionStatus.NotStarted ? "AUCTION STARTING SOON" : "AWAITING SELECTION"}
               </p>
               <p className={`${isIpl2027 ? 'text-white/80' : 'text-gray-500'} text-sm font-bold uppercase tracking-widest mt-4`}>Stay tuned for the next player</p>
            </div>
          </motion.div>
        </div>
        <Marquee show={showProjectorTicker} content={marqueeContent} layout={state.projectorLayout} />
        <SpinWheelBroadcastOverlay target="PROJECTOR" />
      </div>
    );
  }

  const { player: dispPlayer, bid, bidder, status } = display;
  const activePlayer = (state.currentPlayerId && (state.status === AuctionStatus.InProgress || state.status === AuctionStatus.Paused))
      ? (state.players.find(p => String(p.id) === String(state.currentPlayerId)) || dispPlayer)
      : dispPlayer;
  const player = activePlayer;
  const layout = state.projectorLayout || 'STANDARD';



  return (
      <div className="h-screen w-full relative flex flex-col overflow-hidden bg-black">
          <div className={`flex-1 relative overflow-hidden ${showProjectorTicker && layout !== 'IPL_2027' && layout !== 'ADVAYA' ? 'pb-12' : ''}`}>
          {layout === 'STANDARD' && (
              <div className="h-full w-full bg-slate-100 flex flex-col font-sans overflow-hidden relative">
                <Header />
                <div className="absolute inset-0 stadium-bg opacity-10 blur-sm pointer-events-none"></div>
                
                <div className="flex-1 flex gap-6 p-8 min-h-0 relative z-10 items-center justify-center">
                    {/* Player Image with strong frame */}
                    <div className="w-[35%] bg-white rounded-[2rem] shadow-2xl overflow-hidden relative border-[12px] border-white h-[75vh] group">
                        <MediaImage src={player?.photoUrl} alt={player?.name} className="w-full h-full object-cover object-top" />
                    </div>

                    <div className="flex-1 flex flex-col gap-6 h-[75vh]">
                        {/* Name Bar - High Contrast */}
                        <div className="bg-slate-900 rounded-[2rem] p-10 shadow-2xl border border-white/10 flex justify-between items-center relative overflow-hidden">
                            <div className="absolute inset-0 bg-gradient-to-r from-slate-800 to-transparent opacity-50"></div>
                            <div className="relative z-10">
                                <div className="flex items-center gap-4 mb-3">
                                    <span className="bg-yellow-500 text-black px-4 py-1 rounded-lg text-xs font-black uppercase tracking-widest">{player?.category}</span>
                                    <div className="flex items-center gap-2 text-slate-400 font-bold tracking-[0.3em] uppercase text-xs">
                                        <Globe className="w-4 h-4" /> {player?.nationality}
                                    </div>
                                </div>
                                <h1 className="text-7xl font-black text-white leading-none mb-3 drop-shadow-lg">{player?.name}</h1>
                                <div className="flex items-center gap-6">
                                    <p className="text-3xl text-yellow-500 font-black flex items-center uppercase tracking-wide italic">
                                        <Star className="w-8 h-8 mr-3 fill-yellow-500"/> {player?.role || player?.speciality}
                                    </p>
                                </div>
                            </div>
                            <div className="text-right bg-white/10 backdrop-blur-xl p-6 rounded-2xl border border-white/20 relative z-10">
                                <p className="text-[10px] text-slate-400 font-black uppercase tracking-widest mb-1">Base Valuation</p>
                                <p className="text-5xl font-black text-white font-mono italic">₹{player ? getEffectiveBasePrice(player, state.categories).toLocaleString() : '0'}</p>
                            </div>
                        </div>

                        {/* Bid Display */}
                        <div className="flex-1 bg-white rounded-[2rem] p-8 shadow-2xl relative overflow-hidden flex flex-col justify-center items-center border-[12px] border-slate-900">
                            {showSoldOverlay && status === 'SOLD' && (
                                <div className="absolute inset-0 z-50 flex items-center justify-center bg-green-600/95 backdrop-blur-md animate-fade-in">
                                    <div className="text-center group">
                                        <div className="bg-white text-green-700 font-black text-[12vh] px-20 py-6 border-[16px] border-green-700 -rotate-3 shadow-2xl animate-bounce-in tracking-widest uppercase mb-10">SOLD</div>
                                        {bidder && (
                                            <div className="bg-slate-900 text-white px-12 py-6 rounded-full shadow-2xl flex items-center gap-8 animate-slide-up border-4 border-white">
                                                {bidder.logoUrl ? <MediaImage src={bidder.logoUrl} className="w-20 h-20 rounded-2xl bg-white p-2 object-contain" /> : <div className="w-20 h-20 rounded-2xl bg-slate-700 flex items-center justify-center font-bold text-4xl">{bidder.name.charAt(0)}</div>}
                                                <div className="text-left">
                                                    <p className="text-xs text-slate-400 font-bold uppercase tracking-widest">New Acquisition</p>
                                                    <p className="text-5xl font-black">{bidder.name}</p>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {status === 'UNSOLD' && (
                                <div className="absolute inset-0 z-50 flex items-center justify-center bg-red-600/95 backdrop-blur-md animate-fade-in">
                                    <div className="bg-white text-red-600 font-black text-[12vh] px-20 py-6 border-[16px] border-red-600 rotate-12 shadow-2xl animate-bounce-in tracking-widest uppercase italic">UNSOLD</div>
                                </div>
                            )}

                            <p className="text-slate-400 font-black text-2xl uppercase tracking-[0.8em] mb-6">{bidder ? 'CURRENT BID' : 'STARTING PRICE'}</p>
                            <div className={`text-[18vh] leading-none font-black tabular-nums transition-all ${bidder ? 'text-slate-900 scale-110' : 'text-slate-300'}`}>
                                {bid.toLocaleString()}
                            </div>
                            
                            {status === 'LIVE' && bidder && (
                                <div className="mt-10 bg-slate-900 text-white px-10 py-5 rounded-3xl flex items-center gap-6 animate-slide-up shadow-2xl border-b-8 border-yellow-500">
                                    <div className="text-right">
                                        <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">Leading Bidder</p>
                                        <p className="text-4xl font-black italic">{bidder.name}</p>
                                    </div>
                                    {bidder.logoUrl ? <MediaImage src={bidder.logoUrl} className="w-16 h-16 rounded-xl bg-white p-1" /> : <div className="w-16 h-16 bg-slate-700 rounded-xl" />}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Footer Ticker */}
                <div className="mt-auto flex gap-4 h-[20vh] relative z-20 bg-gray-100 shrink-0 p-4 pt-0">
                    <div className="w-1/3 bg-white rounded-3xl shadow-lg border border-gray-200 p-6 flex flex-col justify-center relative overflow-hidden">
                        <div className="absolute top-0 left-0 w-2 h-full bg-highlight"></div>
                        <h3 className="text-gray-400 font-bold uppercase text-sm tracking-widest mb-2 flex items-center"><TrendingUp className="w-4 h-4 mr-2"/> Recent Activity</h3>
                        <div className="text-2xl lg:text-3xl font-black text-gray-800 leading-tight line-clamp-2">{latestLog || "Auction in progress..."}</div>
                    </div>
                    <div className="flex-1 bg-gray-900 rounded-3xl shadow-lg border border-gray-800 p-6 overflow-hidden flex flex-col">
                        <h3 className="text-gray-400 font-bold uppercase text-sm tracking-widest mb-3 flex items-center"><Wallet className="w-4 h-4 mr-2"/> Team Purses Remaining</h3>
                        <div className="flex-1 overflow-x-auto overflow-y-hidden flex items-center gap-4 custom-scrollbar">
                            {state.teams.map(team => (
                                <div key={team.id} className="min-w-[180px] bg-gray-800 p-4 rounded-2xl border border-gray-700 flex items-center gap-4 shrink-0 hover:border-highlight/50 transition-colors">
                                    {team.logoUrl ? <MediaImage src={team.logoUrl} className="w-10 h-10 rounded-full bg-white p-1 object-contain" /> : <div className="w-10 h-10 rounded-full bg-gray-600 flex items-center justify-center text-white font-bold text-lg">{team.name.charAt(0)}</div>}
                                    <div className="min-w-0">
                                        <h4 className="text-white font-black text-sm truncate">{team.name}</h4>
                                        <p className="text-green-400 font-mono font-black text-lg leading-none mt-1">₹{team.budget.toLocaleString()}</p>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
              </div>
          )}

          {layout === 'IPL' && (
              <div className="h-full w-full bg-[#020617] flex flex-col font-sans overflow-hidden relative text-white">
                  <IplRotatingRings />
                  
                  <Header />

                  <div className="flex-1 flex flex-col p-4 relative z-10 items-center justify-start">
                       {/* Main Content Box from Image */}
                       <AnimatePresence>
                           <motion.div 
                                key={player?.id || 'live-lot'}
                                initial={{ opacity: 0, scale: 0.95 }}
                                animate={{ opacity: 1, scale: 1 }}
                                transition={{ duration: 0.35, ease: "easeOut" }}
                                className="w-[95%] h-[65%] border-4 border-white/40 rounded-[2.5rem] bg-black/60 backdrop-blur-3xl p-8 flex flex-col relative overflow-hidden shadow-[0_0_120px_rgba(59,130,246,0.4)]"
                           >
                            <div className="flex items-center justify-end mb-2">
                                <div className="bg-yellow-500 text-black px-6 py-1.5 rounded-xl font-black text-lg italic tracking-widest uppercase shadow-lg">
                                    LIVE BIDDING
                                </div>
                            </div>

                            <div className="flex-1 flex gap-10 items-center px-4">
                                 {/* Left: Player Circle */}
                                 <div className="relative w-[30%] aspect-square flex items-center justify-center shrink-0">
                                      <motion.div 
                                        animate={{ rotate: 360, scale: [1, 1.05, 1] }}
                                        transition={{ rotate: { duration: 12, repeat: Infinity, ease: "linear" }, scale: { duration: 4, repeat: Infinity } }}
                                        className="absolute inset-[-25px] rounded-full border-[8px] border-blue-500/20 border-t-yellow-500/60 border-b-yellow-500/60 shadow-[0_0_60px_rgba(59,130,246,0.3)]"
                                      />
                                      <motion.div 
                                        animate={{ rotate: -360 }}
                                        transition={{ duration: 25, repeat: Infinity, ease: "linear" }}
                                        className="absolute inset-[-12px] rounded-full border-[1.5px] border-white/20 border-dashed"
                                      />
                                      <motion.div 
                                        initial={{ scale: 0.8, opacity: 0 }}
                                        animate={{ scale: 1, opacity: 1 }}
                                        className="w-full h-full rounded-full border-[10px] border-[#0d1333] overflow-hidden shadow-[0_0_80px_rgba(0,0,0,1)] bg-gradient-to-b from-blue-900 via-blue-950 to-black z-10"
                                      >
                                           <MediaImage src={player?.photoUrl} className="w-full h-full object-cover object-top filter contrast-125" referrerPolicy="no-referrer" />
                                      </motion.div>
                                 </div>

                                 {/* Right: Details */}
                                 <div className="flex-1 flex flex-col gap-4 justify-center pl-4">
                                      <div className="space-y-0.5">
                                          <motion.p 
                                            initial={{ opacity: 0, scale: 0.8 }}
                                            animate={{ opacity: 1, scale: 1 }}
                                            className="text-blue-400 font-black text-4xl lg:text-5xl uppercase tracking-[0.4em] italic mb-2"
                                          >
                                              {player?.category || 'PLATINUM SET'}
                                          </motion.p>
                                          <motion.h2 
                                            initial={{ opacity: 0, x: 50 }}
                                            animate={{ opacity: 1, x: 0 }}
                                            className="text-6xl lg:text-8xl font-black italic text-white tracking-tighter uppercase leading-none drop-shadow-[0_10px_40px_rgba(0,0,0,1)] truncate"
                                          >
                                              {player?.name}
                                          </motion.h2>
                                      </div>

                                      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                                           <motion.div 
                                                initial={{ opacity: 0, y: 20 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                transition={{ delay: 0.3 }}
                                                className="bg-blue-900/40 p-4 rounded-3xl border border-white/10 relative overflow-hidden"
                                            >
                                                <div className="relative z-10">
                                                    <p className="text-blue-400 text-[10px] font-black uppercase tracking-widest mb-0.5">PLAYER SKILL</p>
                                                    <p className="text-2xl font-black text-white italic tracking-tighter leading-tight truncate">{player?.role || player?.speciality}</p>
                                                </div>
                                                <Trophy className="absolute right-[-5px] bottom-[-5px] w-14 h-14 text-white/5 rotate-[-12deg]" />
                                            </motion.div>
                                            
                                            <motion.div 
                                                 initial={{ opacity: 0, y: 20 }}
                                                 animate={{ opacity: 1, y: 0 }}
                                                 transition={{ delay: 0.35 }}
                                                 className="bg-slate-900/60 p-4 rounded-3xl border border-white/10 flex flex-col justify-center px-6 shadow-inner relative overflow-hidden"
                                             >
                                                 <div className="relative z-10">
                                                     <p className="text-yellow-500/60 text-[10px] font-black uppercase tracking-widest mb-0.5 font-mono">BASE PRICE</p>
                                                     <p className="text-4xl font-black text-white italic tracking-tighter font-mono leading-none">
                                                         ₹ {player ? getEffectiveBasePrice(player, state.categories).toLocaleString() : '0'}
                                                     </p>
                                                 </div>
                                                 <div className="absolute right-[-10px] bottom-[-10px] opacity-10">
                                                     <Wallet className="w-16 h-16 text-white" />
                                                 </div>
                                            </motion.div>
                                           <motion.div 
                                                initial={{ opacity: 0, y: 20 }}
                                                animate={{ opacity: 1, y: 0 }}
                                                transition={{ delay: 0.4 }}
                                                className="bg-slate-900/80 p-4 rounded-3xl border border-white/10 flex items-center justify-between"
                                            >
                                                <div className="flex-1">
                                                    <p className="text-yellow-500 text-[10px] font-black uppercase tracking-widest mb-0.5 italic opacity-80">
                                                        {bidder ? 'CURRENT BID' : 'OPENING BID'}
                                                    </p>
                                                    <p className="text-5xl font-black text-white italic tracking-tighter uppercase leading-tight font-mono drop-shadow-[0_0_20px_rgba(255,255,255,0.4)]">
                                                        ₹ {bid.toLocaleString()}
                                                    </p>
                                                </div>
                                                {bidder && (
                                                    <motion.div 
                                                        initial={{ x: 20, opacity: 0 }}
                                                        animate={{ x: 0, opacity: 1 }}
                                                        className="flex items-center gap-3 bg-blue-600/10 p-2 rounded-2xl border border-blue-500/20"
                                                    >
                                                        <div className="flex flex-col items-end shrink-0">
                                                            <span className="text-2xl font-black text-white uppercase tracking-tighter truncate max-w-[150px] drop-shadow-md italic">
                                                                {bidder.name}
                                                            </span>
                                                            <span className="text-xs font-bold text-yellow-500 uppercase tracking-widest leading-none">LEADING BIDDER</span>
                                                        </div>
                                                        {bidder.logoUrl ? (
                                                            <MediaImage src={bidder.logoUrl} className="w-14 h-14 object-contain bg-white rounded-full p-1 shadow-2xl border border-white/10" />
                                                        ) : (
                                                            <div className="w-14 h-14 bg-blue-900 rounded-full flex items-center justify-center text-xl font-black text-white italic">
                                                                {bidder.name.charAt(0)}
                                                            </div>
                                                        )}
                                                    </motion.div>
                                                )}
                                           </motion.div>
                                      </div>
                                 </div>
                            </div>

                            {/* Bottom: Price Boxes with higher impact */}
                            <div className="mt-8 grid grid-cols-2 gap-8 h-32 shrink-0">
                                 <motion.div 
                                    initial={{ x: -100, opacity: 0 }}
                                    animate={{ x: 0, opacity: 1 }}
                                    className="bg-gradient-to-r from-blue-600 via-blue-500 to-transparent p-0.5 rounded-[1.5rem] shadow-[0_0_50px_rgba(37,99,235,0.4)]"
                                 >
                                      <div className="h-full w-full bg-[#050505] rounded-[1.5rem] flex items-center justify-between px-10 border border-white/20">
                                          <div className="flex flex-col">
                                              <span className="text-blue-400 text-[12px] font-black uppercase tracking-[0.2em] leading-none mb-2 font-mono">CURRENT VALUATION</span>
                                              <div className="flex items-baseline gap-3">
                                                  <span className="text-4xl font-black text-yellow-500 italic">₹</span>
                                                  <motion.span 
                                                    key={bid}
                                                    initial={{ scale: 1.2, filter: "brightness(200%)" }}
                                                    animate={{ scale: 1, filter: "brightness(100%)" }}
                                                    className="text-6xl font-black text-white italic font-mono tracking-tighter"
                                                  >
                                                      {bid.toLocaleString()}
                                                  </motion.span>
                                              </div>
                                          </div>
                                          {bidder && (
                                              <div className="bg-blue-600 px-6 py-4 rounded-2xl border-2 border-white/30 flex items-center gap-4 shadow-[0_0_30px_rgba(37,99,235,0.6)] animate-pulse">
                                                   {bidder.logoUrl ? <MediaImage src={bidder.logoUrl} className="w-14 h-14 object-contain bg-white rounded-full p-1 shrink-0" /> : <div className="w-14 h-14 bg-blue-900 rounded-full flex items-center justify-center font-black text-2xl shrink-0">{bidder.name.charAt(0)}</div>}
                                                   <span className="text-3xl font-black italic uppercase tracking-tighter truncate max-w-[200px] text-white drop-shadow-md">{bidder.name}</span>
                                              </div>
                                          )}
                                      </div>
                                 </motion.div>
                                 <motion.div 
                                    initial={{ x: 100, opacity: 0 }}
                                    animate={{ x: 0, opacity: 1 }}
                                    className="bg-gradient-to-l from-yellow-700 via-yellow-600/40 to-transparent p-0.5 rounded-[1.5rem] shadow-2xl"
                                 >
                                      <div className="h-full w-full bg-[#050505] rounded-[1.5rem] flex flex-col justify-center items-center border border-yellow-500/30">
                                          <span className="text-yellow-500 text-[12px] font-black uppercase tracking-[0.5em] mb-2 font-mono opacity-60">STARTING PRICE</span>
                                          <p className="text-5xl font-black text-white italic tracking-tighter font-mono leading-none">
                                              ₹ {player ? getEffectiveBasePrice(player, state.categories).toLocaleString() : '0'}
                                          </p>
                                      </div>
                                 </motion.div>
                            </div>

                            {/* Status Overlays */}
                            <AnimatePresence>
                                {showSoldOverlay && soldAnimationPlayer && status === 'SOLD' && (
                                    <motion.div 
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        exit={{ opacity: 0 }}
                                        className="absolute inset-0 z-[100] flex flex-col items-center justify-center bg-[#020617]/95 backdrop-blur-[50px] overflow-hidden"
                                    >
                                        {/* Particle Bursts */}
                                        {[...Array(12)].map((_, i) => (
                                            <motion.div
                                                key={i}
                                                initial={{ scale: 0, x: 0, y: 0, opacity: 1 }}
                                                animate={{ 
                                                    scale: [0, 1.5, 0], 
                                                    x: (Math.random() - 0.5) * 1200, 
                                                    y: (Math.random() - 0.5) * 1200,
                                                    opacity: [1, 1, 0]
                                                }}
                                                transition={{ duration: 2.5, ease: "easeOut", delay: 0.1 }}
                                                className="absolute w-4 h-4 bg-yellow-500 rounded-full"
                                            />
                                        ))}

                                        <motion.div
                                            initial={{ scale: 0, rotate: -45, y: -100 }}
                                            animate={{ scale: 1.4, rotate: -8, y: 0 }}
                                            transition={{ type: "spring", stiffness: 260, damping: 20 }}
                                            className="bg-yellow-500 text-black font-black text-[14vw] px-32 py-12 shadow-[0_0_200px_rgba(234,179,8,0.9)] border-[20px] border-black flex flex-col items-center italic tracking-tighter ring-[40px] ring-white/10 relative z-20"
                                        >
                                            <span className="drop-shadow-[0_10px_20px_rgba(0,0,0,0.6)]">SOLD</span>
                                        </motion.div>

                                        <motion.div 
                                            initial={{ y: 100, opacity: 0 }}
                                            animate={{ y: 0, opacity: 1 }}
                                            transition={{ delay: 0.3 }}
                                            className="flex flex-col items-center mt-12 relative z-20"
                                        >
                                            <div className="flex items-center gap-12 bg-black/80 backdrop-blur-2xl p-14 rounded-[5rem] border-4 border-yellow-500 shadow-[0_50px_100px_rgba(0,0,0,0.9)] scale-110">
                                                {soldAnimationPlayer.bidder?.logoUrl ? (
                                                    <MediaImage src={soldAnimationPlayer.bidder.logoUrl} className="w-48 h-48 object-contain bg-white p-4 rounded-full shadow-2xl border-4 border-blue-900" />
                                                ) : (
                                                    <div className="w-48 h-48 bg-blue-900 rounded-full flex items-center justify-center text-8xl font-black text-white italic">{soldAnimationPlayer.bidder?.name?.charAt(0) || '?'}</div>
                                                )}
                                                <div className="flex flex-col">
                                                    <p className="text-blue-400 font-bold uppercase tracking-[0.5em] mb-2 font-mono">CONGRATULATIONS</p>
                                                    <h3 className="text-8xl font-black uppercase tracking-tighter text-white italic leading-none drop-shadow-lg">
                                                        {soldAnimationPlayer.bidder?.name}
                                                    </h3>
                                                    <p className="text-5xl font-black text-yellow-500 mt-6 font-mono border-t border-white/10 pt-6">
                                                        ₹ {soldAnimationPlayer.bid.toLocaleString()}
                                                    </p>
                                                </div>
                                            </div>
                                        </motion.div>
                                        
                                        {/* Background Celebration Elements */}
                                        <motion.div 
                                            animate={{ scale: [1, 1.5, 1], opacity: [0.1, 0.3, 0.1] }}
                                            transition={{ duration: 2, repeat: Infinity }}
                                            className="absolute inset-0 bg-[radial-gradient(circle_at_center,_white_0%,_transparent_70%)] z-10 pointer-events-none"
                                        />
                                    </motion.div>
                                )}

                                {status === 'UNSOLD' && !showSoldOverlay && (
                                    <motion.div 
                                        initial={{ scale: 0.5, rotate: 30, opacity: 0 }}
                                        animate={{ scale: 1, rotate: 12, opacity: 1 }}
                                        exit={{ scale: 1.5, opacity: 0 }}
                                        className="absolute inset-0 z-50 flex items-center justify-center bg-red-950/95 backdrop-blur-3xl"
                                    >
                                        <div className="bg-red-600 text-white font-black text-9xl px-24 py-10 shadow-[0_0_120px_rgba(220,38,38,1)] italic border-[12px] border-white tracking-widest ring-[20px] ring-red-500/30">
                                            UNSOLD
                                        </div>
                                    </motion.div>
                                )}
                            </AnimatePresence>
                       </motion.div>
                       </AnimatePresence>

                       {/* Team Purses at Bottom */}
                       <div className="w-[98%] mt-4 min-h-[140px] mb-12 bg-slate-900/80 backdrop-blur-3xl rounded-[3rem] border-2 border-white/10 p-6 flex flex-col shadow-[0_20px_100px_rgba(0,0,0,0.6)] relative z-[20]">
                              <p className="text-blue-400 text-xs font-black uppercase tracking-[0.5em] mb-4 flex items-center gap-2">
                                  <div className="w-2 h-2 bg-blue-500 rounded-full shadow-[0_0_15px_rgba(59,130,246,1)] animate-ping"></div>
                                  LIVE TEAM PURSES & STATUS
                              </p>
                              <div className="flex-1 flex flex-wrap items-center justify-start gap-4 px-2">
                                  {state.teams.map((team, idx) => (
                                      <motion.div 
                                        key={team.id} 
                                        initial={{ opacity: 0, y: 20 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ delay: idx * 0.05 }}
                                        className="bg-black/60 px-6 py-5 rounded-2xl border-2 border-white/10 flex items-center gap-6 hover:bg-blue-900/40 transition-all border-l-[6px] border-l-blue-500 shadow-2xl min-w-[320px] flex-1 max-w-[450px]"
                                      >
                                          {team.logoUrl ? (
                                              <MediaImage src={team.logoUrl} className="w-16 h-16 object-contain bg-white p-2 rounded-full shrink-0 shadow-lg border-2 border-white/20" referrerPolicy="no-referrer" />
                                          ) : (
                                                  <div className="w-16 h-16 bg-gradient-to-br from-blue-700 to-blue-900 rounded-full flex items-center justify-center font-black text-2xl shrink-0 italic text-white border-2 border-white/20 shadow-lg">
                                                      {team.name.charAt(0)}
                                                  </div>
                                          )}
                                          <div className="min-w-0 flex-1">
                                              <p className="text-blue-200 font-black text-xs uppercase tracking-wider leading-tight mb-2 drop-shadow-sm whitespace-normal break-words line-clamp-2 h-8 overflow-visible">{team.name}</p>
                                              <div className="flex items-center justify-between">
                                                  <p className="text-white font-mono font-black text-3xl italic leading-none drop-shadow-md whitespace-nowrap">
                                                       ₹ {team.budget.toLocaleString()}
                                                  </p>
                                                  <div className="bg-blue-500/20 px-3 py-1 rounded-lg text-[10px] font-black text-blue-400 border border-blue-400/20 font-mono">
                                                      {team.players.length} / {state.maxPlayersPerTeam}
                                                  </div>
                                              </div>
                                          </div>
                                      </motion.div>
                                  ))}
                              </div>
                       </div>
                  </div>
              </div>
          )}

          {layout === 'IPL_2027' && (() => {
              const effectiveBase = player ? getEffectiveBasePrice(player, state.categories) : 0;
              const maxSquad = state.maxPlayersPerTeam || 15;
              const playerRole = player?.role || player?.speciality || 'PLAYER';
              const playerCategory = player?.category || 'AUCTION POOL';
              const playerNationality = (player?.nationality || '').trim();
              const showTickerSpace = showProjectorTicker;
              const statusLabel = status === 'SOLD'
                  ? (bidder ? `SOLD TO ${bidder.name}` : 'SOLD')
                  : status === 'UNSOLD'
                  ? 'UNSOLD'
                  : bidder
                  ? bidder.name
                  : 'OPENING BID';
              const teamCount = state.teams.length;
              const purseCols = teamCount <= 4 ? Math.max(2, teamCount) : teamCount <= 6 ? 3 : teamCount <= 8 ? 4 : teamCount <= 10 ? 5 : 6;

              return (
                  <div className="h-full w-full bg-[#002b80] flex flex-col font-sans overflow-hidden relative text-white select-none">
                      <Ipl2027Backdrop />
                      <Header />

                      <div className={`flex-1 flex flex-col justify-between px-8 lg:px-14 relative z-10 min-h-0 pt-2 ${showTickerSpace ? 'pb-16' : 'pb-5'}`}>
                          <AnimatePresence mode="wait">
                              <motion.div
                                  key={player?.id || 'ipl2027-lot'}
                                  initial={{ opacity: 0, y: 12 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  transition={{ duration: 0.3, ease: 'easeOut' }}
                                  className="w-full max-w-[1800px] mx-auto flex-1 flex flex-col justify-evenly gap-4 lg:gap-6 min-h-0"
                              >
                                  {/* Upper Row: Broadcast Orbital Portrait + Right Info Stack */}
                                  <div className="flex items-center gap-10 lg:gap-16 min-h-0 px-2">
                                      {/* Left Portrait Circle with Redesigned Broadcast Orbital Frame */}
                                      <div className="relative shrink-0 flex items-center justify-center p-4">
                                          <div className="relative w-[min(27vw,43vh)] h-[min(27vw,43vh)] flex items-center justify-center">
                                              {/* Outer Slow-Rotating Metallic Stadium Arc & Diamond Compass Ring */}
                                              <motion.svg
                                                  animate={{ rotate: 360 }}
                                                  transition={{ duration: 28, repeat: Infinity, ease: 'linear' }}
                                                  viewBox="0 0 280 280"
                                                  className="absolute -inset-6 w-[calc(100%+3rem)] h-[calc(100%+3rem)] pointer-events-none"
                                              >
                                                  {/* 4 Sweeping Metallic Silver Stadium Arcs */}
                                                  <circle
                                                      cx="140"
                                                      cy="140"
                                                      r="132"
                                                      fill="none"
                                                      stroke="#dce4f0"
                                                      strokeWidth="3.5"
                                                      strokeDasharray="135 72"
                                                      strokeLinecap="round"
                                                  />
                                                  {/* 4 Accent Cyan Brackets Offset */}
                                                  <circle
                                                      cx="140"
                                                      cy="140"
                                                      r="123"
                                                      fill="none"
                                                      stroke="#00f0ff"
                                                      strokeWidth="4"
                                                      strokeDasharray="55 138"
                                                      strokeDashoffset="26"
                                                      strokeLinecap="butt"
                                                  />
                                                  {/* 4 Cardinal Diamond Beacons */}
                                                  <polygon points="140,2 146,8 140,14 134,8" fill="#00f0ff" />
                                                  <polygon points="278,140 272,146 266,140 272,134" fill="#ff2e93" />
                                                  <polygon points="140,278 134,272 140,266 146,272" fill="#00f0ff" />
                                                  <polygon points="2,140 8,134 14,140 8,146" fill="#ff2e93" />
                                              </motion.svg>

                                              {/* Counter-Rotating Precision Segmented Turbine Ring */}
                                              <motion.svg
                                                  animate={{ rotate: -360 }}
                                                  transition={{ duration: 16, repeat: Infinity, ease: 'linear' }}
                                                  viewBox="0 0 260 260"
                                                  className="absolute -inset-2.5 w-[calc(100%+1.25rem)] h-[calc(100%+1.25rem)] pointer-events-none"
                                              >
                                                  <circle
                                                      cx="130"
                                                      cy="130"
                                                      r="124"
                                                      fill="none"
                                                      stroke="#ff2e93"
                                                      strokeWidth="5"
                                                      strokeDasharray="48 17"
                                                      strokeLinecap="butt"
                                                  />
                                                  <circle
                                                      cx="130"
                                                      cy="130"
                                                      r="116"
                                                      fill="none"
                                                      stroke="#00e5ff"
                                                      strokeWidth="2.5"
                                                      strokeDasharray="16 14.4"
                                                      strokeLinecap="butt"
                                                  />
                                              </motion.svg>

                                              {/* Inner Solid Cyan Bezel + Solid Royal Studio Frame */}
                                              <div className="w-full h-full rounded-full p-2 bg-[#00c8eb] border-[3px] border-[#eef4fc] shadow-[0_10px_40px_rgba(0,0,0,0.65)] relative z-10">
                                                  <div className="w-full h-full rounded-full border-[5px] border-[#002875] bg-[#003c75] overflow-hidden relative">
                                                      <MediaImage src={player?.photoUrl} highRes loading="eager" className="w-full h-full object-cover object-top" referrerPolicy="no-referrer" alt={player?.name} />
                                                      {status === 'UNSOLD' && (
                                                          <div className="absolute inset-0 bg-[#9b0042]/90 flex items-center justify-center">
                                                              <span style={IPL2027_TEXT_3D} className="text-white font-black text-3xl lg:text-4xl uppercase tracking-widest border-4 border-[#dce4f0] px-5 py-1.5 -rotate-12 shadow-2xl">UNSOLD</span>
                                                          </div>
                                                      )}
                                                  </div>
                                              </div>
                                          </div>
                                      </div>

                                      {/* Right Broadcast Stack (Zoomed & Generously Spaced) */}
                                      <div className="flex-1 min-w-0 flex flex-col justify-center gap-3.5 lg:gap-4">
                                          {/* Player Name */}
                                          <h2
                                              style={IPL2027_TEXT_3D}
                                              className="text-[clamp(2.4rem,4.3vw,5.1rem)] font-black uppercase tracking-tight text-white leading-none truncate pl-3"
                                          >
                                              {player?.name}
                                          </h2>

                                          {/* Solid Magenta Metallic-Trimmed Trapezoidal Banner */}
                                          <div
                                              className="p-[2.5px] bg-[#dce4f0] shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
                                              style={{ clipPath: 'polygon(0 0, 100% 0, 96.5% 100%, 3.5% 100%)' }}
                                          >
                                              <div
                                                  className="bg-[#c4005c] px-10 lg:px-14 py-3 lg:py-4 flex items-center justify-between gap-8"
                                                  style={{ clipPath: 'polygon(0 0, 100% 0, 96.5% 100%, 3.5% 100%)' }}
                                              >
                                                  <div className="min-w-0">
                                                      <p style={IPL2027_TEXT_3D} className="text-2xl md:text-3xl lg:text-4xl font-black uppercase leading-tight text-white truncate">
                                                          {playerNationality || playerCategory}
                                                      </p>
                                                      <p style={IPL2027_TEXT_3D} className="text-sm md:text-lg lg:text-xl font-extrabold uppercase tracking-wider text-cyan-100 truncate mt-0.5">
                                                          {playerRole}
                                                      </p>
                                                  </div>

                                                  <div className="h-12 w-[2px] bg-[#dce4f0]/80 shrink-0" />

                                                  <div className="text-right shrink-0">
                                                      <p style={IPL2027_TEXT_3D} className="text-lg md:text-2xl lg:text-3xl font-black uppercase tracking-wide text-white whitespace-nowrap">
                                                          {playerNationality ? playerCategory : (
                                                              !(state.hidePlayerNumbers || state.draftBoardState?.hidePlayerNumbers) && player?.jerseyNumber
                                                                  ? `JERSEY #${player.jerseyNumber}`
                                                                  : `BASE: ${formatIpl2027Amount(effectiveBase)}`
                                                          )}
                                                      </p>
                                                  </div>
                                              </div>
                                          </div>

                                          {/* Stacked Solid Cobalt-Blue Data Rows with Clean Inner Padding */}
                                          <div className="flex flex-col gap-2.5 lg:gap-3 pt-1">
                                              {/* Header Strip */}
                                              <div className="grid grid-cols-[1.6fr_0.95fr_0.95fr] items-center rounded-xl border-2 border-[#dce4f0]/85 bg-[#00348c] px-7 lg:px-9 py-2 shadow-md">
                                                  <span style={IPL2027_TEXT_3D} className="text-xs md:text-sm lg:text-base font-black uppercase tracking-wider text-cyan-200 pr-4">CATEGORY / LEADING TEAM</span>
                                                  <span style={IPL2027_TEXT_3D} className="text-xs md:text-sm lg:text-base font-black uppercase tracking-wider text-center text-white border-l-2 border-[#dce4f0]/45 px-4">DETAIL / PURSE</span>
                                                  <span style={IPL2027_TEXT_3D} className="text-xs md:text-sm lg:text-base font-black uppercase tracking-wider text-center text-white border-l-2 border-[#dce4f0]/45 px-4">VALUATION / SQUAD</span>
                                              </div>

                                              {/* Row 1: Category & Role & Base Price */}
                                              <div className="grid grid-cols-[1.6fr_0.95fr_0.95fr] items-center rounded-xl border-2 border-[#dce4f0]/85 bg-[#0044b5] px-7 lg:px-9 py-2.5 lg:py-3 shadow-lg">
                                                  <span style={IPL2027_TEXT_3D} className="text-lg md:text-2xl lg:text-[1.7rem] font-black uppercase tracking-tight text-white truncate pr-4">
                                                      {playerCategory}
                                                  </span>
                                                  <span style={IPL2027_TEXT_3D} className="text-lg md:text-2xl lg:text-[1.7rem] font-black uppercase tracking-tight text-center text-white border-l-2 border-[#dce4f0]/45 truncate px-4">
                                                      {playerRole}
                                                  </span>
                                                  <span style={IPL2027_TEXT_3D} className="text-lg md:text-2xl lg:text-[1.7rem] font-black uppercase tracking-tight text-center text-[#00f0ff] border-l-2 border-[#dce4f0]/45 tabular-nums whitespace-nowrap px-4">
                                                      BASE {formatIpl2027Amount(effectiveBase)}
                                                  </span>
                                              </div>

                                              {/* Row 2: Current Leading Team (FIT TO SECTION - FULL TEAM NAME, NO TRUNCATE) */}
                                              <div className="grid grid-cols-[1.6fr_0.95fr_0.95fr] items-center rounded-xl border-2 border-[#dce4f0]/90 bg-[#004ec9] px-7 lg:px-9 py-2.5 lg:py-3 shadow-lg">
                                                  <div className="flex items-center gap-3.5 min-w-0 pr-4">
                                                      {bidder ? (
                                                          <>
                                                              {bidder.logoUrl ? (
                                                                  <MediaImage src={bidder.logoUrl} className="w-10 h-10 lg:w-11 lg:h-11 rounded-full bg-white p-0.5 object-contain shrink-0 border-2 border-[#dce4f0]" referrerPolicy="no-referrer" alt={bidder.name} />
                                                              ) : (
                                                                  <div className="w-10 h-10 rounded-full bg-[#c4005c] border border-[#dce4f0] flex items-center justify-center font-black text-base shrink-0">{bidder.name.charAt(0)}</div>
                                                              )}
                                                              <span
                                                                  style={IPL2027_TEXT_3D}
                                                                  className={`${getFitTeamTextClass(bidder.name, 'md')} font-black uppercase tracking-tight text-white whitespace-normal break-words leading-tight`}
                                                              >
                                                                  {bidder.name}
                                                              </span>
                                                          </>
                                                      ) : (
                                                          <span style={IPL2027_TEXT_3D} className="text-lg md:text-2xl lg:text-[1.7rem] font-black uppercase tracking-tight text-cyan-200">
                                                              OPEN FOR BIDDING
                                                          </span>
                                                      )}
                                                  </div>
                                                  <span style={IPL2027_TEXT_3D} className="text-lg md:text-2xl lg:text-[1.7rem] font-black uppercase tracking-tight text-center text-white border-l-2 border-[#dce4f0]/45 tabular-nums px-4 whitespace-nowrap">
                                                      {bidder ? `${formatIpl2027Amount(bidder.budget)} LEFT` : `${state.teams.length} TEAMS`}
                                                  </span>
                                                  <span style={IPL2027_TEXT_3D} className="text-lg md:text-2xl lg:text-[1.7rem] font-black uppercase tracking-tight text-center text-white border-l-2 border-[#dce4f0]/45 tabular-nums px-4 whitespace-nowrap">
                                                      {bidder ? `${bidder.players?.length || 0}/${maxSquad} SQUAD` : `INC +${formatIpl2027Amount(state.bidIncrement || 0)}`}
                                                  </span>
                                              </div>
                                          </div>
                                      </div>
                                  </div>

                                  {/* Dual Beveled Solid Magenta Trapezoids with Metallic Borders (Price + Leading Team Name) */}
                                  <div className="flex items-stretch gap-5 lg:gap-8 w-full px-2">
                                      {/* Left Value Trapezoid */}
                                      <div
                                          className="w-[33%] shrink-0 p-[3px] bg-[#dce4f0] shadow-[0_10px_28px_rgba(0,0,0,0.55)]"
                                          style={{ clipPath: 'polygon(0 0, 100% 0, 92% 100%, 6% 100%)' }}
                                      >
                                          <div
                                              className="h-full bg-[#c4005c] py-3 lg:py-4 px-10 lg:px-14 flex items-center justify-center"
                                              style={{ clipPath: 'polygon(0 0, 100% 0, 92% 100%, 6% 100%)' }}
                                          >
                                              <motion.span
                                                  key={bid}
                                                  initial={{ scale: 1.1 }}
                                                  animate={{ scale: 1 }}
                                                  style={IPL2027_TEXT_3D}
                                                  className="text-4xl md:text-5xl lg:text-6xl font-black text-white tabular-nums tracking-tight whitespace-nowrap"
                                              >
                                                  {formatIpl2027Amount(bid)}
                                              </motion.span>
                                          </div>
                                      </div>

                                      {/* Right Status Label Trapezoid (Shows Full Bidding Team Name + Logo) */}
                                      <div
                                          className="flex-1 min-w-0 p-[3px] bg-[#dce4f0] shadow-[0_10px_28px_rgba(0,0,0,0.55)]"
                                          style={{ clipPath: 'polygon(3.5% 0, 100% 0, 95.5% 100%, 0 100%)' }}
                                      >
                                          <div
                                              className="h-full bg-[#c4005c] py-3 lg:py-4 px-12 lg:px-16 flex items-center justify-center gap-4"
                                              style={{ clipPath: 'polygon(3.5% 0, 100% 0, 95.5% 100%, 0 100%)' }}
                                          >
                                              {bidder && status !== 'UNSOLD' && (
                                                  bidder.logoUrl ? (
                                                      <MediaImage src={bidder.logoUrl} className="w-11 h-11 lg:w-14 lg:h-14 rounded-full bg-white p-1 object-contain border-2 border-[#dce4f0] shrink-0" referrerPolicy="no-referrer" alt={bidder.name} />
                                                  ) : (
                                                      <div className="w-11 h-11 lg:w-14 lg:h-14 rounded-full bg-[#002875] border-2 border-[#dce4f0] flex items-center justify-center font-black text-lg text-white shrink-0">
                                                          {bidder.name.charAt(0)}
                                                      </div>
                                                  )
                                              )}
                                              <span
                                                  style={IPL2027_TEXT_3D}
                                                  className={`${getFitTeamTextClass(statusLabel, 'lg')} font-black uppercase tracking-tight text-white text-center leading-tight whitespace-normal break-words`}
                                              >
                                                  {statusLabel}
                                              </span>
                                          </div>
                                      </div>
                                  </div>
                              </motion.div>
                          </AnimatePresence>

                          {/* Bottom Fit-to-Page Remaining Team Purse Section with Clean Spacing */}
                          {state.teams.length > 0 && (
                              <div className="w-full max-w-[1800px] mx-auto shrink-0 bg-[#001d5c] border-2 border-[#dce4f0] rounded-2xl p-3.5 lg:p-4 shadow-[0_10px_35px_rgba(0,0,0,0.65)]">
                                  <div className="flex items-center justify-between mb-3 px-2">
                                      <div className="flex items-center gap-3">
                                          <span
                                              style={IPL2027_TEXT_3D}
                                              className="bg-[#c4005c] border border-[#dce4f0] text-white text-xs lg:text-sm font-black uppercase tracking-[0.2em] px-4 py-1 rounded-md"
                                          >
                                              REMAINING TEAM PURSE
                                          </span>
                                          <span className="text-xs lg:text-sm font-black text-[#00f0ff] uppercase tracking-widest">
                                              {state.teams.length} FRANCHISES
                                          </span>
                                      </div>
                                      <span className="text-xs font-bold text-slate-200 uppercase tracking-widest">
                                          MAX SQUAD: {maxSquad}
                                      </span>
                                  </div>

                                  <div
                                      className="grid gap-3"
                                      style={{ gridTemplateColumns: `repeat(${purseCols}, minmax(0, 1fr))` }}
                                  >
                                      {state.teams.map((team) => {
                                          const isLeading = bidder && String(bidder.id) === String(team.id);
                                          return (
                                              <div
                                                  key={team.id}
                                                  className={`rounded-xl border-2 px-3.5 py-2.5 flex items-center gap-3 transition-colors ${
                                                      isLeading
                                                          ? 'bg-[#b80054] border-[#00f0ff] shadow-[0_0_16px_rgba(0,240,255,0.4)]'
                                                          : 'bg-[#003b9e] border-[#dce4f0]/65'
                                                  }`}
                                              >
                                                  {team.logoUrl ? (
                                                      <div className="w-9 h-9 lg:w-11 lg:h-11 rounded-full bg-white p-0.5 shrink-0 flex items-center justify-center border border-[#dce4f0]">
                                                          <MediaImage src={team.logoUrl} className="w-full h-full object-contain rounded-full" alt={team.name} referrerPolicy="no-referrer" />
                                                      </div>
                                                  ) : (
                                                      <div className="w-9 h-9 lg:w-11 lg:h-11 rounded-full bg-[#002266] border border-[#dce4f0] shrink-0 flex items-center justify-center font-black text-sm text-white">
                                                          {team.name.charAt(0)}
                                                      </div>
                                                  )}
                                                  <div className="min-w-0 flex-1">
                                                      <p
                                                          style={IPL2027_TEXT_3D}
                                                          className={`${getFitTeamTextClass(team.name, 'sm')} font-black uppercase text-white whitespace-normal break-words leading-tight`}
                                                      >
                                                          {team.name}
                                                      </p>
                                                      <div className="flex items-center justify-between gap-2 mt-1">
                                                          <span className={`font-black text-sm lg:text-base tabular-nums whitespace-nowrap ${isLeading ? 'text-[#00f0ff]' : 'text-[#fde047]'}`}>
                                                              {formatIpl2027Amount(team.budget)}
                                                          </span>
                                                          <span className="text-[10px] lg:text-xs font-black text-white bg-[#001b52] px-2 py-0.5 rounded border border-[#dce4f0]/40 tabular-nums shrink-0">
                                                              {team.players?.length || 0}/{maxSquad}
                                                          </span>
                                                      </div>
                                                  </div>
                                              </div>
                                          );
                                      })}
                                  </div>
                              </div>
                          )}
                      </div>

                      {/* SOLD Full-Stage Celebration Overlay matching IPL 2027 Solid Metallic Palette */}
                      <AnimatePresence>
                          {showSoldOverlay && soldAnimationPlayer && status === 'SOLD' && (
                              <motion.div
                                  initial={{ opacity: 0 }}
                                  animate={{ opacity: 1 }}
                                  exit={{ opacity: 0 }}
                                  className="absolute inset-0 z-[100] flex flex-col items-center justify-center bg-[#002266] px-8"
                              >
                                  <Ipl2027Backdrop />
                                  <motion.div
                                      initial={{ scale: 0.7, y: 40 }}
                                      animate={{ scale: 1, y: 0 }}
                                      transition={{ type: 'spring', stiffness: 220, damping: 20 }}
                                      className="relative z-10 flex flex-col items-center max-w-5xl w-full"
                                  >
                                      <div
                                          className="p-[3px] bg-[#dce4f0] shadow-[0_12px_45px_rgba(0,0,0,0.75)] mb-10"
                                          style={{ clipPath: 'polygon(5% 0, 100% 0, 95% 100%, 0 100%)' }}
                                      >
                                          <div
                                              className="bg-[#c4005c] px-24 py-5"
                                              style={{ clipPath: 'polygon(5% 0, 100% 0, 95% 100%, 0 100%)' }}
                                          >
                                              <span style={IPL2027_TEXT_3D} className="text-7xl lg:text-9xl font-black uppercase tracking-widest text-white">
                                                  SOLD
                                              </span>
                                          </div>
                                      </div>

                                      <div className="w-full rounded-[2.5rem] border-2 border-[#dce4f0] bg-[#00338d] p-8 lg:p-10 flex items-center justify-between gap-8 shadow-[0_20px_70px_rgba(0,0,0,0.75)]">
                                          <div className="flex items-center gap-8 min-w-0 flex-1">
                                              {soldAnimationPlayer.bidder?.logoUrl ? (
                                                  <MediaImage src={soldAnimationPlayer.bidder.logoUrl} className="w-32 h-32 rounded-full bg-white p-3 object-contain border-4 border-[#dce4f0] shadow-2xl shrink-0" referrerPolicy="no-referrer" />
                                              ) : (
                                                  <div className="w-32 h-32 rounded-full bg-[#c4005c] border-4 border-[#dce4f0] flex items-center justify-center text-6xl font-black text-white shrink-0">
                                                      {soldAnimationPlayer.bidder?.name?.charAt(0) || '?'}
                                                  </div>
                                              )}
                                              <div className="min-w-0 flex-1">
                                                  <p className="text-[#00f0ff] font-black uppercase tracking-[0.35em] text-sm mb-2">
                                                      CONGRATULATIONS • {soldAnimationPlayer.player.name}
                                                  </p>
                                                  <h3 style={IPL2027_TEXT_3D} className={`${getFitTeamTextClass(soldAnimationPlayer.bidder?.name || 'FRANCHISE', 'lg')} font-black uppercase text-white tracking-tight whitespace-normal break-words leading-tight`}>
                                                      {soldAnimationPlayer.bidder?.name || 'FRANCHISE'}
                                                  </h3>
                                              </div>
                                          </div>
                                          <div className="text-right shrink-0">
                                              <p className="text-pink-200 font-black uppercase tracking-widest text-xs mb-1">FINAL PRICE</p>
                                              <p style={IPL2027_TEXT_3D} className="text-5xl lg:text-7xl font-black text-[#00f0ff] tabular-nums">
                                                  {formatIpl2027Amount(soldAnimationPlayer.bid)}
                                              </p>
                                          </div>
                                      </div>
                                  </motion.div>
                              </motion.div>
                          )}
                      </AnimatePresence>
                  </div>
              );
          })()}

          {layout === 'MODERN' && (
              <div className="h-full w-full bg-black flex flex-col font-sans overflow-hidden relative text-white">
                  <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,_rgba(20,20,20,1)_0%,_rgba(0,0,0,1)_100%)]"></div>
                  
                  <Header />

                  <div className="flex-1 flex p-10 gap-10 min-h-0 relative z-10">
                      <div className="w-[42%] bg-zinc-950 rounded-[3rem] overflow-hidden relative border border-white/10 shadow-2xl flex flex-col">
                          <div className="flex-1 relative">
                             <MediaImage src={player?.photoUrl} className="w-full h-full object-cover object-top" />
                             <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-transparent"></div>
                          </div>
                          <div className="p-10 bg-black/40 backdrop-blur-md">
                              <div className="flex items-center gap-4 mb-6">
                                  <span className="bg-teal-500 text-black px-6 py-2 rounded-xl font-black text-xl uppercase tracking-widest shadow-[0_0_30px_rgba(20,184,166,0.3)]">{player?.category}</span>
                                  <span className="text-white/40 font-mono text-lg">SCAN_PID/{player?.id.toString().slice(-4)}</span>
                              </div>
                              <h2 className="text-7xl font-black uppercase tracking-tighter leading-none mb-6 italic drop-shadow-2xl">{player?.name}</h2>
                              <div className="flex gap-12 border-t border-white/10 pt-8">
                                  <div>
                                      <p className="text-white/40 text-[10px] font-bold uppercase tracking-widest mb-2">Primary Speciality</p>
                                      <p className="text-2xl font-bold uppercase text-teal-400">{player?.role || player?.speciality || player?.category}</p>
                                  </div>
                                  <div className="h-12 w-px bg-white/10"></div>
                                  <div>
                                      <p className="text-white/40 text-[10px] font-bold uppercase tracking-widest mb-2">Base Valuation</p>
                                      <p className="text-2xl font-bold font-mono text-white italic">₹{player ? getEffectiveBasePrice(player, state.categories).toLocaleString() : '0'}</p>
                                  </div>
                              </div>
                          </div>
                      </div>

                      <div className="flex-1 flex flex-col gap-10">
                          <div className="flex-1 bg-zinc-900/60 backdrop-blur-md rounded-[3rem] border border-white/10 relative overflow-hidden flex flex-col items-center justify-center shadow-inner">
                              {showSoldOverlay && status === 'SOLD' && (
                                  <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/95 backdrop-blur-3xl animate-fade-in text-center">
                                      <div className="text-teal-400 font-black text-[12vw] italic tracking-tighter leading-none animate-bounce-in mb-12 drop-shadow-[0_0_50px_rgba(20,184,166,0.5)]">SOLD</div>
                                      {bidder && (
                                          <div className="flex items-center gap-10 bg-white/5 p-10 rounded-[3rem] border border-white/10 animate-slide-up shadow-2xl">
                                              {bidder.logoUrl ? <MediaImage src={bidder.logoUrl} className="w-24 h-24 object-contain bg-white p-2 rounded-2xl" /> : <div className="w-24 h-24 bg-zinc-800 rounded-2xl flex items-center justify-center text-4xl font-bold">{bidder.name.charAt(0)}</div>}
                                              <div className="text-left">
                                                  <p className="text-white/40 text-xs font-bold uppercase tracking-widest mb-2">Acquired By Entity</p>
                                                  <h3 className="text-5xl font-black uppercase italic text-white tracking-tight">{bidder.name}</h3>
                                              </div>
                                          </div>
                                      )}
                                  </div>
                              )}

                              {status === 'UNSOLD' && (
                                  <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/95 backdrop-blur-3xl animate-fade-in">
                                      <div className="text-red-500 font-black text-[12vw] italic tracking-tighter leading-none animate-bounce-in drop-shadow-[0_0_50px_rgba(239,68,68,0.4)]">UNSOLD</div>
                                  </div>
                              )}

                              <div className="text-white/5 font-black text-[18vw] absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none uppercase italic tracking-tighter">DATASET</div>
                              
                              <p className="text-teal-400 font-mono text-2xl tracking-[0.6em] mb-6 relative z-10 opacity-60">CURRENTVAL_NODE</p>
                              <div className="text-[22vh] font-black text-white leading-none tabular-nums relative z-10 italic tracking-tighter drop-shadow-[0_20px_60px_rgba(0,0,0,0.8)]">{bid.toLocaleString()}</div>
                              
                              {status === 'LIVE' && bidder && (
                                  <div className="mt-14 flex items-center gap-6 bg-white/5 px-12 py-6 rounded-full border border-teal-500/20 relative z-10 animate-slide-up shadow-2xl">
                                      <div className="w-4 h-4 bg-teal-400 rounded-full animate-ping"></div>
                                      <span className="text-white/40 font-bold uppercase tracking-[0.3em] text-[10px]">Leader Presence Detected:</span>
                                      <span className="text-4xl font-black uppercase italic text-white tracking-widest">{bidder.name}</span>
                                  </div>
                              )}
                          </div>

                          <div className="h-36 flex gap-6">
                              <div className="flex-1 bg-zinc-900 rounded-[2.5rem] border border-white/10 p-6 flex flex-col justify-center overflow-hidden">
                                  <p className="text-white/40 text-[10px] font-bold uppercase tracking-widest mb-4 flex items-center"><TrendingUp className="text-teal-400 w-4 h-4 mr-2" /> Live Ticker Data</p>
                                  <div className="flex-1 overflow-x-auto flex items-center gap-6 custom-scrollbar pb-2">
                                      {state.teams.map(team => (
                                          <div key={team.id} className="min-w-[200px] bg-white/5 p-4 rounded-2xl border border-white/5 flex items-center gap-4 shrink-0">
                                              {team.logoUrl ? <MediaImage src={team.logoUrl} className="w-10 h-10 object-contain bg-white rounded-lg p-1" /> : <div className="w-10 h-10 bg-zinc-800 rounded-lg flex items-center justify-center font-bold text-[10px]">{team.name.charAt(0)}</div>}
                                              <div className="min-w-0">
                                                  <p className="text-white/40 font-bold text-[10px] uppercase truncate">{team.name}</p>
                                                  <p className="text-teal-400 font-mono font-bold text-lg leading-none mt-1">₹{team.budget.toLocaleString()}</p>
                                              </div>
                                          </div>
                                      ))}
                                  </div>
                              </div>
                          </div>
                      </div>
                  </div>
              </div>
          )}
          {layout === 'ADVAYA' && (
              <div className="h-screen w-full bg-transparent flex flex-col font-sans overflow-hidden relative text-white">
                  <div className="absolute top-10 left-10 z-50">
                      <MediaImage src={state.auctionLogoUrl || state.systemLogoUrl} className="h-20 w-auto object-contain" />
                  </div>
                  
                  <div className="flex-1 flex flex-col items-center justify-end pb-20 relative z-10 p-10">
                       {/* Lower Third Widget for Advaya */}
                       <div className="w-full max-w-[1400px] flex items-end gap-10">
                           {/* Left: Base Price info */}
                           <div className="flex-1 flex flex-col items-end pb-4">
                               <div className="bg-black/80 backdrop-blur-md border-l-4 border-yellow-500 px-6 py-4 rounded-tl-3xl shadow-2xl transform skew-x-[-12deg] w-[300px]">
                                   <div className="transform skew-x-[12deg] text-right">
                                       <p className="text-yellow-500 font-black text-xs uppercase tracking-[0.3em] mb-1 opacity-70">BASE PRICE</p>
                                       <p className="text-4xl font-black italic tracking-tighter">₹ {player ? getEffectiveBasePrice(player, state.categories).toLocaleString() : '0'}</p>
                                   </div>
                               </div>
                           </div>

                           {/* Middle: Main Player Plate */}
                           <div className="shrink-0 flex flex-col items-center relative gap-4">
                               <div className="relative group">
                                    <div className="absolute inset-[-10px] rounded-full border-4 border-yellow-500/20 border-t-yellow-500 border-b-yellow-500 animate-spin-slow"></div>
                                    <div className="w-48 h-48 rounded-full border-8 border-[#050505] overflow-hidden shadow-[0_0_60px_rgba(0,0,0,1)] relative z-10 advaya-border-glow p-1">
                                        <MediaImage src={player?.photoUrl} className="w-full h-full object-cover object-top" />
                                    </div>
                               </div>

                               <div className="w-[600px] bg-[#050505] border-t-4 border-yellow-500 rounded-2xl p-6 shadow-[0_30px_100px_rgba(0,0,0,1)] relative flex flex-col items-center">
                                    <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-full px-8 py-1 bg-yellow-500 text-black font-black italic tracking-widest text-sm uppercase rounded-t-lg">
                                        {player?.category}
                                    </div>
                                    <h2 className="text-6xl font-black uppercase italic tracking-tighter leading-none mb-2 text-center w-full truncate">{player?.name}</h2>
                                    <p className="text-yellow-500/80 font-black uppercase tracking-[0.4em] text-xs italic">{player?.role || player?.speciality}</p>
                               </div>
                           </div>

                           {/* Right: Current Bid & Stats */}
                           <div className="flex-1 flex flex-col items-start gap-4 pb-4">
                               <div className="bg-black/80 backdrop-blur-md border-r-4 border-yellow-500 px-8 py-4 rounded-tr-3xl shadow-2xl transform skew-x-[-12deg] w-[400px] flex justify-between items-center h-[88px]">
                                   <div className="transform skew-x-[-12deg]">
                                       <p className="text-yellow-500 font-black text-xs uppercase tracking-[0.3em] mb-1 opacity-70">CURRENT BID</p>
                                       <p className="text-5xl font-black italic tracking-tighter tabular-nums">₹ {bid.toLocaleString()}</p>
                                   </div>
                                   {bidder && (
                                       <div className="transform skew-x-[-12deg] flex items-center gap-3">
                                           {bidder.logoUrl ? <MediaImage src={bidder.logoUrl} className="w-12 h-12 object-contain bg-white rounded-xl p-1" /> : <div className="w-12 h-12 bg-yellow-600 rounded-xl flex items-center justify-center font-black">{bidder.name.charAt(0)}</div>}
                                           <p className="text-xl font-black uppercase italic tracking-tighter leading-tight max-w-[120px] truncate">{bidder.name}</p>
                                       </div>
                                   )}
                               </div>

                               {/* Squad Table Overlay */}
                               <div className="bg-[#050505]/95 backdrop-blur-xl border border-white/10 rounded-2xl p-4 shadow-2xl min-w-[300px] transform skew-x-[12deg]">
                                    <div className="transform skew-x-[-12deg]">
                                        <table className="w-full text-[10px] font-bold text-gray-400">
                                           <thead>
                                               <tr className="border-b border-white/10">
                                                   <th className="text-left pb-2">TEAMS</th>
                                                   <th className="text-right pb-2 px-4">PURSE REM</th>
                                                   <th className="text-right pb-2">PLAYERS</th>
                                               </tr>
                                           </thead>
                                           <tbody>
                                               {state.teams.slice(0, 3).map(team => (
                                                   <tr key={team.id} className="border-b border-white/5 last:border-0">
                                                       <td className="py-2 text-white truncate max-w-[80px]">{team.name}</td>
                                                       <td className="py-2 text-yellow-500 text-right px-4">₹{(team.budget/10000000).toFixed(2)}Cr</td>
                                                       <td className="py-2 text-right text-white">{team.players.length}</td>
                                                   </tr>
                                               ))}
                                           </tbody>
                                        </table>
                                    </div>
                               </div>
                           </div>
                       </div>

                       {/* Sold Animation Absolute - Advaya */}
                       {showSoldOverlay && status === 'SOLD' && (
                           <motion.div 
                               initial={{ scale: 0.5, opacity: 0, y: 100 }}
                               animate={{ scale: 1, opacity: 1, y: 0 }}
                               className="absolute bottom-[30%] z-[100] bg-yellow-500 text-black font-black text-9xl px-20 py-8 shadow-[0_0_150px_rgba(234,179,8,0.8)] -rotate-3 border-[12px] border-black italic tracking-tighter"
                           >
                               SOLD
                           </motion.div>
                       )}
                  </div>
              </div>
          )}

          {layout === 'NEON' && (
              <div className="h-full w-full bg-black flex flex-col font-sans overflow-hidden relative text-white">
                  <Header />
                  <div className="absolute inset-0 bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.06),rgba(0,255,0,0.02),rgba(0,0,255,0.06))] z-50 pointer-events-none" style={{ backgroundSize: '100% 2px, 3px 100%' }}></div>
                  
                  <div className="flex-1 flex p-8 gap-8 min-h-0 relative z-10">
                      <div className="w-[40%] relative">
                          <div className="absolute inset-0 bg-magenta-500 blur-[100px] opacity-20"></div>
                          <div className="h-full bg-zinc-900 rounded-[2rem] border-2 border-magenta-500/50 overflow-hidden relative shadow-[0_0_40px_rgba(255,0,255,0.2)]">
                              <MediaImage src={player?.photoUrl} className="w-full h-full object-cover" />
                              <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-transparent"></div>
                              <div className="absolute bottom-8 left-8 right-8">
                                  <div className="bg-cyan-500 text-black px-4 py-1 rounded-sm font-black text-sm uppercase tracking-widest inline-block mb-4 shadow-[0_0_15px_rgba(6,182,212,0.8)]">
                                      {player?.category}
                                  </div>
                                  <h2 className="text-6xl font-black uppercase italic tracking-tighter leading-none text-white drop-shadow-[0_0_10px_rgba(255,255,255,0.5)] mb-2">{player?.name}</h2>
                                  <p className="text-2xl font-black text-cyan-400 italic tracking-widest uppercase flex items-center gap-2"><Zap className="w-6 h-6"/> {player?.role || player?.speciality}</p>
                              </div>
                          </div>
                      </div>

                      <div className="flex-1 flex flex-col gap-8">
                          <div className="flex-1 bg-black rounded-[2rem] border-2 border-cyan-500/50 relative overflow-hidden flex flex-col items-center justify-center shadow-[0_0_40px_rgba(6,182,212,0.2)]">
                              {showSoldOverlay && status === 'SOLD' && (
                                  <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/90 backdrop-blur-md animate-fade-in">
                                      <div className="text-magenta-500 font-black text-[12vw] italic tracking-tighter leading-none animate-bounce-in drop-shadow-[0_0_30px_rgba(255,0,255,0.8)]">SOLD</div>
                                      {bidder && (
                                          <div className="flex items-center gap-6 bg-zinc-900 p-6 rounded-2xl border-2 border-cyan-500 animate-slide-up shadow-[0_0_20px_rgba(6,182,212,0.4)]">
                                              {bidder.logoUrl ? <MediaImage src={bidder.logoUrl} className="w-20 h-20 object-contain bg-white p-1 rounded-full" /> : <div className="w-20 h-20 bg-cyan-600 rounded-full flex items-center justify-center text-3xl font-bold">{bidder.name.charAt(0)}</div>}
                                              <div>
                                                  <p className="text-cyan-400 text-xs font-bold uppercase tracking-widest mb-1">Acquired By</p>
                                                  <h3 className="text-4xl font-black uppercase italic text-white">{bidder.name}</h3>
                                              </div>
                                          </div>
                                      )}
                                  </div>
                              )}

                              {status === 'UNSOLD' && (
                                  <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md animate-fade-in">
                                      <div className="text-red-500 font-black text-[12vw] italic tracking-tighter leading-none animate-bounce-in drop-shadow-[0_0_30px_rgba(239,68,68,0.8)]">UNSOLD</div>
                                  </div>
                              )}

                              <p className="text-cyan-400 font-mono text-xl tracking-[0.8em] mb-4 opacity-50">CURRENT_BID</p>
                              <div className="text-[18vh] font-black text-white leading-none tabular-nums italic tracking-tighter drop-shadow-[0_0_40px_rgba(6,182,212,0.6)]">{bid.toLocaleString()}</div>
                              
                              {status === 'LIVE' && bidder && (
                                  <div className="mt-10 flex items-center gap-6 bg-magenta-500/10 px-10 py-4 rounded-full border-2 border-magenta-500 animate-slide-up shadow-[0_0_20px_rgba(255,0,255,0.3)]">
                                      <div className="w-4 h-4 bg-magenta-500 rounded-full animate-ping"></div>
                                      <span className="text-magenta-500 font-black uppercase tracking-widest text-xl italic">{bidder.name}</span>
                                  </div>
                              )}
                          </div>

                          <div className="h-32 bg-zinc-900 rounded-[2rem] border-2 border-yellow-400/30 p-4 flex items-center gap-6 overflow-hidden shadow-[0_0_20px_rgba(250,204,21,0.1)]">
                              <div className="shrink-0 bg-yellow-400 text-black p-3 rounded-xl font-black italic">PURSES</div>
                              <div className="flex-1 overflow-x-auto flex items-center gap-6 custom-scrollbar">
                                  {state.teams.map(team => (
                                      <div key={team.id} className="min-w-[150px] flex flex-col shrink-0">
                                          <p className="text-white/40 text-[10px] font-bold uppercase truncate">{team.name}</p>
                                          <p className="text-yellow-400 font-mono font-black text-xl">₹{team.budget.toLocaleString()}</p>
                                      </div>
                                  ))}
                              </div>
                          </div>
                      </div>
                  </div>
              </div>
          )}

          {layout === 'FUTURISTIC' && (
              <div className="h-full w-full bg-[#0a0a0f] flex flex-col font-mono overflow-hidden relative text-cyan-400">
                  <Header />
                  {/* HUD Elements */}
                  <div className="absolute inset-0 border-[20px] border-cyan-500/5 pointer-events-none z-50"></div>
                  <div className="absolute top-0 left-0 w-full h-full bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-10 pointer-events-none"></div>
                  
                  <div className="flex-1 flex p-10 gap-10 min-h-0 relative z-10">
                      {/* Player Data Frame */}
                      <div className="w-[42%] flex flex-col gap-6">
                          <div className="flex-1 bg-black rounded-tl-[4rem] rounded-br-[4rem] border-2 border-cyan-500/30 overflow-hidden relative group">
                              <div className="absolute top-0 left-0 w-full h-full bg-cyan-500/5 opacity-0 group-hover:opacity-100 transition-opacity"></div>
                              <MediaImage src={player?.photoUrl} className="w-full h-full object-cover grayscale hover:grayscale-0 transition-all duration-500" />
                              <div className="absolute inset-0 bg-gradient-to-t from-black via-black/20 to-transparent"></div>
                              
                              {/* Data Readout Overlay */}
                              <div className="absolute top-6 right-6 text-right">
                                  <div className="text-[8px] text-cyan-500/50 uppercase mb-1">ID_SCAN</div>
                                  <div className="text-xs font-bold text-cyan-400">PX-{player?.id.toString().slice(-6)}</div>
                              </div>

                              <div className="absolute bottom-10 left-10 right-10">
                                  <div className="h-px w-full bg-gradient-to-r from-cyan-500 to-transparent mb-4"></div>
                                  <h2 className="text-6xl font-black uppercase tracking-tighter text-white mb-2">{player?.name}</h2>
                                  <div className="flex gap-4">
                                      <div className="bg-cyan-500/10 px-4 py-1 border border-cyan-500/30 rounded-sm">
                                          <span className="text-[10px] uppercase font-bold text-cyan-400">{player?.category}</span>
                                      </div>
                                      <div className="bg-cyan-500/10 px-4 py-1 border border-cyan-500/30 rounded-sm">
                                          <span className="text-[10px] uppercase font-bold text-cyan-400">{player?.role || player?.speciality}</span>
                                      </div>
                                  </div>
                              </div>
                          </div>
                          
                          <div className="grid grid-cols-2 gap-6 h-24">
                              <div className="bg-black border border-cyan-500/20 p-4 rounded-xl flex flex-col justify-center">
                                  <span className="text-[8px] text-cyan-500/50 uppercase mb-1">Base_Valuation</span>
                                  <p className="text-2xl font-black text-white">₹{player ? getEffectiveBasePrice(player, state.categories).toLocaleString() : '0'}</p>
                              </div>
                              <div className="bg-black border border-cyan-500/20 p-4 rounded-xl flex flex-col justify-center">
                                  <span className="text-[8px] text-cyan-500/50 uppercase mb-1">Origin_Node</span>
                                  <p className="text-2xl font-black text-white uppercase">{player?.nationality}</p>
                              </div>
                          </div>
                      </div>

                      {/* Bidding Core */}
                      <div className="flex-1 flex flex-col gap-6">
                          <div className="flex-1 bg-black rounded-tr-[4rem] rounded-bl-[4rem] border-2 border-cyan-500/30 relative overflow-hidden flex flex-col items-center justify-center">
                              {/* Scanline Effect */}
                              <div className="absolute inset-0 bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.1)_50%)] z-20 pointer-events-none" style={{ backgroundSize: '100% 4px' }}></div>
                              
                              {showSoldOverlay && status === 'SOLD' && (
                                  <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/95 backdrop-blur-xl animate-fade-in">
                                      <div className="text-cyan-400 font-black text-[10vw] tracking-widest animate-pulse mb-8 border-y-4 border-cyan-400 px-10 py-2">SOLD_CORE</div>
                                      {bidder && (
                                          <div className="flex items-center gap-8 bg-cyan-500/5 p-8 rounded-2xl border border-cyan-500/40 animate-slide-up">
                                              {bidder.logoUrl ? <MediaImage src={bidder.logoUrl} className="w-24 h-24 object-contain bg-white p-1 rounded-sm" /> : <div className="w-24 h-24 bg-cyan-900 flex items-center justify-center text-4xl font-bold">{bidder.name.charAt(0)}</div>}
                                              <div>
                                                  <p className="text-cyan-500/50 text-[10px] font-bold uppercase tracking-widest mb-2">Target_Entity</p>
                                                  <h3 className="text-5xl font-black uppercase text-white">{bidder.name}</h3>
                                                  <p className="text-2xl font-bold text-cyan-400 mt-2">VAL: {bid.toLocaleString()}</p>
                                              </div>
                                          </div>
                                      )}
                                  </div>
                              )}

                              {status === 'UNSOLD' && (
                                  <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/95 backdrop-blur-xl animate-fade-in">
                                      <div className="text-red-500 font-black text-[10vw] tracking-widest animate-pulse border-y-4 border-red-500 px-10 py-2">UNSOLD_ERR</div>
                                  </div>
                              )}

                              <div className="absolute top-10 left-10 flex items-center gap-2">
                                  <div className="w-2 h-2 bg-cyan-500 animate-ping"></div>
                                  <span className="text-[10px] uppercase tracking-widest text-cyan-500/50">Bidding.Active</span>
                              </div>

                              <div className="text-[20vh] font-black text-white leading-none tabular-nums tracking-tighter drop-shadow-[0_0_50px_rgba(6,182,212,0.4)]">{bid.toLocaleString()}</div>
                              
                              {status === 'LIVE' && bidder && (
                                  <div className="mt-12 flex flex-col items-center animate-slide-up">
                                      <div className="text-[10px] text-cyan-500/50 uppercase tracking-[0.5em] mb-4">Leading_Entity</div>
                                      <div className="bg-cyan-500/10 px-12 py-4 border border-cyan-500/50 rounded-sm relative">
                                          <div className="absolute -top-1 -left-1 w-2 h-2 bg-cyan-500"></div>
                                          <div className="absolute -bottom-1 -right-1 w-2 h-2 bg-cyan-500"></div>
                                          <span className="text-4xl font-black uppercase text-white tracking-widest">{bidder.name}</span>
                                      </div>
                                  </div>
                              )}
                          </div>

                          {/* Data Stream Ticker */}
                          <div className="h-24 bg-black border border-cyan-500/20 p-4 flex items-center gap-8 overflow-hidden">
                              <div className="shrink-0 text-cyan-500/50 text-[10px] font-bold uppercase tracking-[0.3em] rotate-180" style={{ writingMode: 'vertical-rl' }}>PURSE_DATA</div>
                              <div className="flex-1 overflow-x-auto flex items-center gap-10 custom-scrollbar">
                                  {state.teams.map(team => (
                                      <div key={team.id} className="flex flex-col shrink-0 border-l border-cyan-500/20 pl-4">
                                          <span className="text-[8px] text-cyan-500/30 uppercase mb-1">{team.name}</span>
                                          <span className="text-xl font-black text-white">₹{team.budget.toLocaleString()}</span>
                                      </div>
                                  ))}
                              </div>
                          </div>
                      </div>
                  </div>
              </div>
          )}
          </div>
          <Marquee show={showProjectorTicker} content={marqueeContent} layout={state.projectorLayout} />
          <SpinWheelBroadcastOverlay target="PROJECTOR" />
      </div>
  );
};

export default ProjectorScreen;
