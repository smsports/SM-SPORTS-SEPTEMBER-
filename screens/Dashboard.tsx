import React, { useEffect, useRef } from 'react';
import LiveAdminPanel from '../components/LiveAdminPanel';
import AuctionRoom from './AuctionRoom';
import TradingPanel from '../components/TradingPanel';
import TeamPostAuctionView from '../components/TeamPostAuctionView';
import AdminPostAuctionView from '../components/AdminPostAuctionView';
import { useAuction } from '../hooks/useAuction';
import { AuctionStatus, UserRole, ProjectorLayout, OBSLayout } from '../types';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, Wallet, Users, LogOut, Trophy, Home, ShieldAlert, ArrowRightLeft, Clock, CreditCard, CheckCircle, Shuffle, Calculator, Monitor, Cast } from 'lucide-react';
import confetti from 'canvas-confetti';
import { SpinningWheelModal } from '../components/SpinningWheelModal';
import TeamStrategyCalculator from '../components/TeamStrategyCalculator';
import CategoryDraftBoard from '../components/DraftBoard/CategoryDraftBoard';
import { resolveTeamSquad, resolveDraftTeamSquad } from '../utils';

import { useTheme } from '../contexts/ThemeContext';
import ThemeToggle from '../components/ThemeToggle';
import { MediaImage } from '../components/MediaImage';

const Dashboard: React.FC = () => {
  const { state, userProfile, logout, error, joinAuction, updateAuctionType, updateTheme } = useAuction();
  const getAutoDeleteRemainingDays = () => {
    if (state.isLifetime) return 'Lifetime (Never deleted)';
    const created = state.createdAt || Date.now();
    const retentionLimit = state.defaultRetentionDays || 30;
    const expiryTime = created + retentionLimit * 24 * 60 * 60 * 1000;
    const remainingMs = expiryTime - Date.now();
    const remainingDays = Math.ceil(remainingMs / (24 * 60 * 60 * 1000));
    return remainingDays > 0 ? remainingDays : 0;
  };
  const { theme } = useTheme();
  const navigate = useNavigate();
  const { id: auctionId } = useParams<{ id: string }>();

  useEffect(() => { if (auctionId) joinAuction(auctionId); }, [auctionId]);

  const lastStateStatusRef = useRef<AuctionStatus | null>(null);
  const lastPlayerIdRef = useRef<string | number | null>(null);

  useEffect(() => {
    if (state.status === AuctionStatus.Sold && state.currentPlayerId) {
      const isNewSold = lastStateStatusRef.current !== AuctionStatus.Sold || lastPlayerIdRef.current !== state.currentPlayerId;
      if (isNewSold) {
        // Trigger high-fidelity paper blast confetti
        confetti({
          particleCount: 150,
          spread: 85,
          origin: { y: 0.6 }
        });
      }
    }
    lastStateStatusRef.current = state.status;
    lastPlayerIdRef.current = state.currentPlayerId;
  }, [state.status, state.currentPlayerId]);

  const isDark = theme === 'dark';
  const isSuperAdmin = userProfile?.role === UserRole.SUPER_ADMIN;
  const isAuctionCreator = state.createdBy === userProfile?.uid;
  const isAdmin = userProfile?.role === UserRole.ADMIN || isSuperAdmin || isAuctionCreator;
  const isTeamOwner = userProfile?.role === UserRole.TEAM_OWNER;
  const myTeam = isTeamOwner ? state.teams.find(t => String(t.id) === String(userProfile?.teamId)) : null;
  const [view, setView] = React.useState<'AUCTION' | 'TRADE'>('AUCTION');
  const [showWheelModal, setShowWheelModal] = React.useState(false);
  const [showStrategyModal, setShowStrategyModal] = React.useState(false);

  // If there is a critical error (like auction not found), show a clean error state
  if (error) {
    return (
      <div className={`min-h-screen flex items-center justify-center p-6 transition-colors duration-500 ${isDark ? 'bg-primary' : 'bg-gray-50'}`}>
        <div className={`p-8 rounded-[3rem] border shadow-2xl max-w-md w-full text-center transition-all duration-500 ${isDark ? 'bg-secondary border-accent/30 shadow-accent/5' : 'bg-white border-gray-200 shadow-xl'}`}>
          <div className="w-20 h-20 bg-red-500/10 rounded-full flex items-center justify-center mx-auto mb-6">
            <AlertCircle className="w-10 h-10 text-red-500" />
          </div>
          <h2 className={`text-2xl font-black mb-2 uppercase tracking-tight ${isDark ? 'text-white' : 'text-gray-900'}`}>Something went wrong</h2>
          <p className={`mb-8 leading-relaxed font-black uppercase text-[10px] tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>
            {error === 'Auction not found' 
              ? 'This auction room does not exist or has been removed. Please check the link and try again.' 
              : 'We encountered an error loading the auction data. Please refresh the page.'}
          </p>
          <button 
            onClick={() => navigate('/')}
            className={`w-full font-black py-5 rounded-2xl transition-all flex items-center justify-center gap-3 uppercase tracking-[0.2em] text-xs shadow-xl active:scale-95 ${isDark ? 'bg-accent text-primary hover:bg-amber-400 shadow-accent/20' : 'bg-accent text-white hover:bg-amber-600 shadow-accent/20'}`}
          >
            <Home className="w-5 h-5" /> Return to Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`h-screen max-h-screen font-sans flex flex-col overflow-hidden transition-colors duration-500 ${isDark ? 'bg-primary text-white' : 'bg-[#f8faff] text-gray-900'}`}>
      <header className={`shadow-md border-b shrink-0 z-40 transition-colors duration-500 ${isDark ? 'bg-secondary border-accent/20' : 'bg-white border-gray-100'}`}>
        <div className="w-full px-4 lg:px-6 py-2 flex justify-between items-center">
          
          <div className="flex items-center gap-4 cursor-pointer group" onClick={() => navigate('/')}>
             <div className={`w-12 h-12 rounded-2xl border p-2 shadow-xl flex items-center justify-center overflow-hidden transition-all group-hover:scale-110 ${isDark ? 'bg-black border-accent/50 shadow-accent/5' : 'bg-white border-gray-200 shadow-gray-200/50'}`}>
                {state.systemLogoUrl ? (
                    <MediaImage src={state.systemLogoUrl} className="max-w-full max-h-full object-contain" alt="Logo" />
                ) : (
                    <Trophy className={`w-full h-full ${isDark ? 'text-accent' : 'text-accent'}`} />
                )}
             </div>
             
             <div className="flex flex-col">
                 {isTeamOwner && myTeam ? (
                     <>
                        <span className={`text-lg md:text-xl font-black leading-tight uppercase tracking-tighter ${isDark ? 'text-white' : 'text-gray-900'}`}>{myTeam.name}</span>
                        <span className={`text-[9px] uppercase font-black tracking-[0.4em] ${isDark ? 'text-accent' : 'text-accent'}`}>Team Owner Dashboard</span>
                     </>
                 ) : (
                     <>
                        <span className={`text-lg font-black sm:hidden uppercase tracking-tighter ${isDark ? 'text-white' : 'text-gray-900'}`}>SM SPORTS</span>
                        <span className={`text-[9px] font-black uppercase tracking-[0.3em] px-3 py-1 rounded-lg w-fit ${isDark ? 'bg-accent/10 text-accent border border-accent/20' : 'bg-accent/10 text-accent border border-accent/20'}`}>
                            {isSuperAdmin ? 'Root Operator' : (isAdmin ? 'Administrator' : 'Spectator View')}
                        </span>
                     </>
                 )}
             </div>
          </div>

           {isTeamOwner && myTeam && state.status !== AuctionStatus.Finished && (() => {
               const resolvedHeaderSquadCount = state.auctionType === 'DRAFT_BOARD'
                   ? resolveDraftTeamSquad(myTeam, state.players, state.draftBoardState?.history || []).length
                   : resolveTeamSquad(myTeam, state.players).length;
               return state.auctionType === 'DRAFT_BOARD' ? (
                   <div className={`flex items-center gap-3 px-4 py-2 rounded-2xl border shadow-inner ml-auto mr-4 transition-colors ${isDark ? 'bg-primary/50 border-zinc-800' : 'bg-gray-50 border-gray-200'}`}>
                       <div className="flex items-center gap-2">
                           <Users className="w-4 h-4 text-amber-400" />
                           <span className={`uppercase text-[10px] font-black tracking-widest ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Drafted Squad:</span>
                           <b className={`text-lg font-black tracking-tighter leading-none ${isDark ? 'text-white' : 'text-gray-900'}`}>{resolvedHeaderSquadCount}</b>
                       </div>
                   </div>
               ) : (
                   <div className={`flex items-center gap-3 md:gap-6 px-4 md:px-6 py-2.5 rounded-2xl border shadow-inner ml-auto mr-4 transition-colors ${isDark ? 'bg-primary/50 border-zinc-800' : 'bg-gray-50 border-gray-200'}`}>
                       <div className="flex flex-col md:flex-row md:items-center gap-1 md:gap-3">
                           <div className="flex items-center"><Wallet className="w-4 h-4 mr-2 text-green-500" /><span className={`hidden md:inline uppercase text-[10px] font-black tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Remaining:</span></div>
                           <b className="text-green-500 text-xl md:text-2xl font-black tracking-tighter leading-none">₹{myTeam.budget}</b>
                       </div>
                       <div className={`w-px h-8 hidden md:block ${isDark ? 'bg-zinc-800' : 'bg-gray-200'}`}></div>
                       <div className="hidden md:flex items-center gap-3">
                           <Users className="w-4 h-4 text-blue-500" />
                           <span className={`uppercase text-[10px] font-black tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Squad:</span>
                           <b className={`text-xl md:text-2xl font-black tracking-tighter leading-none ${isDark ? 'text-white' : 'text-gray-900'}`}>{resolvedHeaderSquadCount}</b>
                       </div>
                       <div className={`w-px h-8 hidden sm:block ${isDark ? 'bg-zinc-800' : 'bg-gray-200'}`}></div>
                       <button
                           onClick={() => setShowStrategyModal(true)}
                           className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-black text-[10px] uppercase tracking-wider shadow-md transition-all active:scale-95"
                           title="Open Live Strategy & Budget Calculator"
                       >
                           <Calculator className="w-3.5 h-3.5" />
                           <span className="hidden sm:inline">Strategy Calculator</span>
                       </button>
                   </div>
               );
           })()}

           <div className="flex items-center space-x-4">
             <ThemeToggle />
             
             {isSuperAdmin && (
                 <button 
                    onClick={() => navigate('/super-admin')}
                    className={`hidden sm:flex items-center gap-2 border px-5 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-[0.2em] shadow-xl transition-all active:scale-95 ${isDark ? 'bg-slate-900 border-accent/30 text-accent hover:bg-black hover:border-accent' : 'bg-gray-900 border-gray-800 text-white hover:bg-black'}`}
                 >
                    <ShieldAlert className="w-3.5 h-3.5" /> MASTER ACCESS
                 </button>
             )}

             <div className="hidden lg:block text-right">
                <p className={`text-[9px] uppercase tracking-[0.3em] font-black ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Auction Status</p>
              </div>
              <div className="hidden lg:block text-right">
                 <p className={`text-[9px] uppercase tracking-[0.3em] font-black ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Auto-Deletion</p>
                 <div className="flex items-center justify-end gap-2">
                     <Clock className={`w-3.5 h-3.5 ${typeof getAutoDeleteRemainingDays() === 'number' && (getAutoDeleteRemainingDays() as number) <= 5 ? 'text-red-500 animate-pulse' : (isDark ? 'text-zinc-500' : 'text-gray-400')}`} />
                     <p className={`font-black text-[11px] uppercase tracking-widest ${typeof getAutoDeleteRemainingDays() === 'number' && (getAutoDeleteRemainingDays() as number) <= 5 ? 'text-red-500 font-bold animate-pulse' : (isDark ? 'text-zinc-300' : 'text-gray-700')}`}>
                         {typeof getAutoDeleteRemainingDays() === 'number' 
                             ? `${getAutoDeleteRemainingDays()} ${getAutoDeleteRemainingDays() === 1 ? 'day' : 'days'} left` 
                             : getAutoDeleteRemainingDays()}
                     </p>
                 </div>
              </div>
              <div className="hidden lg:block text-right">
                 <p className={`text-[9px] uppercase tracking-[0.3em] font-black ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Auction Status</p>
                <div className="flex items-center justify-end gap-2">
                    <span className={`h-2 w-2 rounded-full ${state.status === AuctionStatus.InProgress ? 'bg-green-500 animate-pulse' : state.status === AuctionStatus.Finished ? 'bg-red-500' : 'bg-yellow-500'}`}></span>
                    <p className={`font-black text-[11px] uppercase tracking-widest ${state.status === AuctionStatus.InProgress ? 'text-green-500' : state.status === AuctionStatus.Finished ? 'text-red-500' : 'text-yellow-500'}`}>
                        {state.status?.replace('_', ' ') || 'LOADING...'}
                    </p>
                </div>
             </div>
             {userProfile ? <button onClick={() => { logout(); navigate('/'); }} className={`transition-colors p-3 rounded-xl border ${isDark ? 'text-zinc-500 hover:text-red-400 bg-zinc-900/50 border-zinc-800' : 'text-gray-400 hover:text-red-500 bg-gray-50 border-gray-200'}`} title="Sign Out"><LogOut className="w-5 h-5" /></button> : <button onClick={() => navigate('/auth')} className="bg-accent hover:bg-amber-400 text-primary font-black py-2.5 px-6 rounded-xl text-xs uppercase tracking-widest transition-all shadow-lg shadow-accent/20">Login</button>}
           </div>
        </div>
      </header>
      
      <div className={`lg:hidden border-b px-4 py-2 flex justify-between items-center text-[10px] font-black uppercase tracking-widest transition-colors ${isDark ? 'bg-secondary/50 border-zinc-800' : 'bg-gray-50 border-gray-200'}`}>
          <div className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${state.status === AuctionStatus.InProgress ? 'bg-green-500 animate-pulse' : 'bg-yellow-500'}`}></span>
              <span className={`${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>{state.status?.replace('_', ' ') || 'LOADING...'}</span>
              <span className="text-zinc-600">|</span>
              <Clock className="w-3.5 h-3.5 text-accent" />
              <span className={`${typeof getAutoDeleteRemainingDays() === 'number' && (getAutoDeleteRemainingDays() as number) <= 5 ? 'text-red-500 font-bold' : (isDark ? 'text-zinc-400' : 'text-gray-500')}`}>
                  {typeof getAutoDeleteRemainingDays() === 'number' ? `${getAutoDeleteRemainingDays()}d left` : 'Lifetime'}
              </span>
          </div>
          <div className={`${isDark ? 'text-accent' : 'text-accent'}`}>{isAdmin ? 'Admin Mode' : (isTeamOwner ? (state.auctionType === 'DRAFT_BOARD' ? 'Draft Board Active' : 'Live Bidding Enabled') : 'Read Only')}</div>
      </div>

      <main className="flex-1 min-h-0 w-full px-2 sm:px-4 lg:px-5 pb-1 overflow-y-auto xl:overflow-hidden flex flex-col">
        {/* Plan Message Banner (Compact) */}
        {!state.isPaid && state.teams.length > 2 && userProfile?.role !== UserRole.SUPER_ADMIN ? (
          <div className={`mb-2 p-2.5 rounded-xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 shrink-0 animate-pulse ${
            isDark ? 'bg-red-950/40 border-red-500/50 text-red-200' : 'bg-red-50 border-red-300 text-red-900'
          }`}>
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-red-500 shrink-0" />
              <div>
                <p className="font-black text-[11px] uppercase tracking-wider text-red-500">
                  Plan required to start auction
                </p>
                <p className={`text-[9px] font-bold ${isDark ? 'text-red-300/80' : 'text-red-700'}`}>
                  Free plan allows up to 2 teams. Currently have {state.teams.length} teams.
                </p>
              </div>
            </div>
            <button
              onClick={() => navigate(`/admin?upgrade=${auctionId}`)}
              className="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[9px] font-black uppercase tracking-widest flex items-center gap-1 shadow-md active:scale-95 whitespace-nowrap"
            >
              <CreditCard className="w-3 h-3" /> Purchase Plan
            </button>
          </div>
        ) : null}

        {/* Navigation Tabs & Format Switcher for Admins (Compact Bar) */}
        {isAdmin && state.status !== AuctionStatus.Finished && (
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2 shrink-0">
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-900/60 p-1 rounded-xl border border-white/5 w-fit">
                    <button 
                        onClick={() => setView('AUCTION')}
                        className={`px-4 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all flex items-center gap-1.5 ${view === 'AUCTION' ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-sm border border-purple-400/40' : 'text-slate-500 hover:text-slate-300'}`}
                    >
                        <Trophy className="w-3.5 h-3.5" /> Bidding Floor
                    </button>
                    <button 
                        onClick={() => setView('TRADE')}
                        className={`px-4 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all flex items-center gap-1.5 ${view === 'TRADE' ? 'bg-amber-600 text-black shadow-sm' : 'text-slate-500 hover:text-slate-300'}`}
                    >
                        <ArrowRightLeft className="w-3.5 h-3.5" /> Trading Terminal
                    </button>
                    <button 
                        type="button"
                        onClick={() => setShowWheelModal(true)}
                        className={`px-3.5 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all flex items-center gap-1.5 ${
                          state.spinWheelState?.isActive 
                            ? 'bg-amber-500 text-black font-black shadow-lg shadow-amber-500/25 animate-pulse' 
                            : 'text-amber-400 hover:bg-amber-500/10 border border-amber-500/20'
                        }`}
                    >
                        <Shuffle className="w-3.5 h-3.5" /> Spin Wheel
                        {state.spinWheelState?.isActive && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                        )}
                    </button>
                </div>

                {/* Instant Broadcast Theme Quick Switcher (Projector + OBS) */}
                {state.auctionType !== 'DRAFT_BOARD' && (
                  <div className="flex flex-wrap items-center gap-1.5 bg-slate-900/90 p-1 rounded-xl border border-white/10 shadow-lg">
                    <button
                      type="button"
                      onClick={async () => {
                        await Promise.all([
                          updateTheme('PROJECTOR', 'IPL_2027'),
                          updateTheme('OBS', 'IPL_2027')
                        ]);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all flex items-center gap-1 border ${
                        state.projectorLayout === 'IPL_2027' && state.obsLayout === 'IPL_2027'
                          ? 'bg-gradient-to-r from-[#d6006b] to-[#005be0] border-[#00f0ff] text-white shadow-md shadow-[#d6006b]/30'
                          : 'bg-white/5 border-white/10 text-pink-200 hover:bg-gradient-to-r hover:from-[#d6006b]/80 hover:to-[#005be0]/80 hover:text-white'
                      }`}
                      title="Switch both Projector and OBS Overlay to IPL 2027 theme"
                    >
                      🏏 IPL 2027
                    </button>

                    <label className="flex items-center gap-1 bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-[9px] font-black uppercase tracking-wider text-slate-300">
                      <Monitor className="w-3 h-3 text-cyan-400 shrink-0" />
                      <span className="hidden md:inline text-slate-400">Proj:</span>
                      <select
                        value={state.projectorLayout || 'STANDARD'}
                        onChange={(e) => updateTheme('PROJECTOR', e.target.value as ProjectorLayout)}
                        aria-label="Projector Theme"
                        className="bg-transparent text-white font-black uppercase text-[9px] focus:outline-none cursor-pointer pr-1"
                      >
                        <option value="STANDARD" className="bg-slate-900 text-white">Standard</option>
                        <option value="IPL" className="bg-slate-900 text-white">IPL Classic</option>
                        <option value="IPL_2027" className="bg-slate-900 text-white">IPL 2027</option>
                        <option value="MODERN" className="bg-slate-900 text-white">Modern</option>
                        <option value="ADVAYA" className="bg-slate-900 text-white">Advaya</option>
                        <option value="NEON" className="bg-slate-900 text-white">Neon</option>
                        <option value="FUTURISTIC" className="bg-slate-900 text-white">Futuristic</option>
                      </select>
                    </label>

                    <label className="flex items-center gap-1 bg-black/40 border border-white/10 rounded-lg px-2 py-1 text-[9px] font-black uppercase tracking-wider text-slate-300">
                      <Cast className="w-3 h-3 text-pink-400 shrink-0" />
                      <span className="hidden md:inline text-slate-400">OBS:</span>
                      <select
                        value={state.obsLayout || 'STANDARD'}
                        onChange={(e) => updateTheme('OBS', e.target.value as OBSLayout)}
                        aria-label="OBS Theme"
                        className="bg-transparent text-white font-black uppercase text-[9px] focus:outline-none cursor-pointer pr-1"
                      >
                        <option value="STANDARD" className="bg-slate-900 text-white">Purple (Standard)</option>
                        <option value="EMERALD_GOLD" className="bg-slate-900 text-white">Green (Emerald Gold)</option>
                        <option value="IPL_2027" className="bg-slate-900 text-white">IPL 2027</option>
                        <option value="ADVAYA" className="bg-slate-900 text-white">Advaya</option>
                        <option value="MINIMAL" className="bg-slate-900 text-white">Minimal</option>
                        <option value="VERTICAL" className="bg-slate-900 text-white">Vertical</option>
                      </select>
                    </label>
                  </div>
                )}

                {/* Instant Auction Style Switcher for Admin */}
                <div className="flex items-center gap-1 bg-slate-900/90 p-1 rounded-xl border border-white/10 shadow-lg">
                    <span className="text-[8px] font-black uppercase tracking-widest text-slate-400 px-2 hidden sm:inline">
                        Mode:
                    </span>
                    <button
                        type="button"
                        onClick={() => updateAuctionType('BIDDING')}
                        className={`px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                            state.auctionType !== 'DRAFT_BOARD'
                                ? 'bg-gradient-to-r from-amber-500 to-yellow-500 text-slate-950 font-black shadow-md'
                                : 'text-slate-400 hover:text-white hover:bg-white/5'
                        }`}
                        title="Switch to Live Bidding Auction"
                    >
                        🔨 Live Bidding
                    </button>
                    <button
                        type="button"
                        onClick={() => updateAuctionType('DRAFT_BOARD')}
                        className={`px-3 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                            state.auctionType === 'DRAFT_BOARD'
                                ? 'bg-gradient-to-r from-indigo-600 to-blue-600 text-white font-black shadow-md ring-1 ring-indigo-400'
                                : 'text-slate-400 hover:text-white hover:bg-white/5'
                        }`}
                        title="Switch to Category Draft Board"
                    >
                        📋 Category Draft Board
                    </button>
                </div>
            </div>
        )}

        {state.status === AuctionStatus.Finished ? (
          <div className="flex-1 overflow-y-auto">
            {isTeamOwner && myTeam ? <TeamPostAuctionView team={myTeam} /> : <AdminPostAuctionView />}
          </div>
        ) : view === 'TRADE' ? (
          <div className="flex-1 overflow-y-auto">
            <TradingPanel />
          </div>
        ) : state.auctionType === 'DRAFT_BOARD' ? (
          <div className="flex-1 min-h-0 h-full">
            <CategoryDraftBoard
              isAdmin={isAdmin}
              isTeamOwner={isTeamOwner}
              myTeam={myTeam}
              auctionId={auctionId}
            />
          </div>
        ) : isAdmin ? (
          <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-12 gap-3 lg:gap-4 h-full">
            <div className="xl:col-span-8 2xl:col-span-8 h-full min-h-0">
              <AuctionRoom />
            </div>
            <div className="xl:col-span-4 2xl:col-span-4 h-full min-h-0">
              <LiveAdminPanel />
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 h-full">
            <AuctionRoom />
          </div>
        )}

        {/* Lucky Wheel Modal */}
        {isAdmin && (
          <SpinningWheelModal 
            isOpen={showWheelModal} 
            onClose={() => setShowWheelModal(false)} 
          />
        )}

        {/* Strategy & Budget Calculator Modal for Team Owner (Bidding Auction Only) */}
        {isTeamOwner && myTeam && state.auctionType !== 'DRAFT_BOARD' && (
          <TeamStrategyCalculator
            team={myTeam}
            isOpen={showStrategyModal}
            onClose={() => setShowStrategyModal(false)}
          />
        )}
      </main>
      <footer className={`text-center py-1.5 border-t font-black uppercase tracking-[0.25em] text-[8px] shrink-0 transition-colors ${isDark ? 'bg-secondary/90 border-accent/10 text-zinc-500' : 'bg-white border-gray-100 text-gray-400'}`}>
        <p>
          &copy; 2026 SM SPORTS • Live Auction System •{' '}
          <a href={`${window.location.origin}/#/obs-overlay/${auctionId}`} target="_blank" className="text-accent hover:underline">Open OBS Overlay</a>
          {' • '}
          <a href={`${window.location.origin}/#/auction/${auctionId}/curator`} target="_blank" className="text-accent hover:underline">Open Curator Portal</a>
        </p>
      </footer>
    </div>
  );
};

export default Dashboard;