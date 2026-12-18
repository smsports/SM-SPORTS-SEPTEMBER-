import React, { useState, useEffect, useMemo } from 'react';
import { useAuction } from '../hooks/useAuction';
import { useTheme } from '../contexts/ThemeContext';
import { AuctionStatus, Team, Player, ProjectorLayout, OBSLayout, UserRole } from '../types';
import TeamStatusCard from '../components/TeamStatusCard';
import { SpinningWheelModal } from './SpinningWheelModal';
import { Play, Check, X, ArrowLeft, Loader2, RotateCcw, AlertOctagon, DollarSign, Cast, Lock, Unlock, Monitor, ChevronDown, Shuffle, Search, User, Palette, Trophy, Gavel, Wallet, Eye, EyeOff, Clock, Zap, Undo2, RefreshCw, LayoutList, ShieldAlert, CreditCard, AlertTriangle, CheckCircle, Users, Copy, ExternalLink, Trash2, Shield, Maximize2, Minimize2, Image as ImageIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { calculateMaxBid, getEffectiveBasePrice, safeUpdateAuctionDoc } from '../utils';
import { db } from '../firebase';
import { MediaImage } from './MediaImage';

const LiveAdminPanel: React.FC = () => {
  const { state, userProfile, sellPlayer, passPlayer, startAuction, undoPlayerSelection, endAuction, resetAuction, resetCurrentPlayer, resetUnsoldPlayers, updateBiddingStatus, toggleSelectionMode, updateTheme, activeAuctionId, placeBid, nextBid, updateSponsorConfig, correctPlayerSale, setAdminView, repairAuctionDocument } = useAuction();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const { teams, players, biddingStatus, playerSelectionMode, categories, maxPlayersPerTeam } = state;
  const navigate = useNavigate();
  const [isProcessing, setIsProcessing] = useState(false);
  const [showWheelModal, setShowWheelModal] = useState(false);
  const [panelView, setPanelView] = useState<'BIDDING' | 'BROADCAST' | 'TEAMS'>('BIDDING');

  // Selected section highlighter color state in bidding panel (persisted)
  const [highlighterColor, setHighlighterColor] = useState<string>(() => {
    return localStorage.getItem('admin_highlighter_color') || 'purple';
  });

  const setHighlighter = (c: string) => {
    setHighlighterColor(c);
    localStorage.setItem('admin_highlighter_color', c);
  };

  const getSectionHighlighterStyle = () => {
    switch (highlighterColor) {
      case 'blue':
        return 'bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-600 text-white shadow-lg shadow-blue-500/30 border border-blue-400/50 ring-1 ring-blue-400/30';
      case 'amber':
        return 'bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-500 text-slate-950 font-black shadow-lg shadow-amber-500/30 border border-amber-300 ring-1 ring-amber-300/40';
      case 'cyan':
        return 'bg-gradient-to-r from-cyan-500 via-sky-500 to-teal-500 text-slate-950 font-black shadow-lg shadow-cyan-500/30 border border-cyan-300 ring-1 ring-cyan-300/40';
      case 'emerald':
        return 'bg-gradient-to-r from-emerald-500 via-teal-500 to-green-600 text-white shadow-lg shadow-emerald-500/30 border border-emerald-400/50 ring-1 ring-emerald-400/30';
      case 'rose':
        return 'bg-gradient-to-r from-rose-600 via-pink-600 to-red-600 text-white shadow-lg shadow-rose-500/30 border border-rose-400/50 ring-1 ring-rose-400/30';
      case 'purple':
      default:
        return 'bg-gradient-to-r from-purple-600 via-indigo-600 to-violet-600 text-white shadow-lg shadow-purple-500/30 border border-purple-400/50 ring-1 ring-purple-400/30';
    }
  };

  const getPillHighlighterStyle = () => {
    switch (highlighterColor) {
      case 'blue':
        return 'bg-blue-600 text-white border border-blue-400 shadow-sm';
      case 'amber':
        return 'bg-amber-500 text-slate-950 font-black border border-amber-300 shadow-sm';
      case 'cyan':
        return 'bg-cyan-500 text-slate-950 font-black border border-cyan-300 shadow-sm';
      case 'emerald':
        return 'bg-emerald-600 text-white border border-emerald-400 shadow-sm';
      case 'rose':
        return 'bg-rose-600 text-white border border-rose-400 shadow-sm';
      case 'purple':
      default:
        return 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white border border-purple-400/60 shadow-sm';
    }
  };

  // Move isRoundActive to component scope to ensure it's accessible by all inner functions
  const isRoundActive = state.status === AuctionStatus.InProgress && state.currentPlayerId;
  
  // Logic: Only block bidding if it's NOT a paid plan AND there are more than 2 teams.
  // This allows free users to test the app with up to 2 teams.
  const isFreeTrialAllowed = teams.length <= 2;
  const hasPaidPlan = state.isPaid === true || userProfile?.role === UserRole.SUPER_ADMIN || isFreeTrialAllowed;

  // Inline Sell State
  const [isSellingMode, setIsSellingMode] = useState(false);
  const [selectedTeamId, setSelectedTeamId] = useState<string>('');
  const [finalPrice, setFinalPrice] = useState<number>(0);

  // Manual Player Selection State
  const [manualPlayerId, setManualPlayerId] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState(''); // New search state
  const [showUnsold, setShowUnsold] = useState(false); // Toggle to include unsold players

  // Undo State
  const [lastAction, setLastAction] = useState<{playerId: string, type: 'SOLD' | 'UNSOLD', name: string} | null>(null);

  const [confirmAction, setConfirmAction] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);
  const [notification, setNotification] = useState<{ message: string; type: 'error' | 'success' } | null>(null);

  const showNotification = (message: string, type: 'error' | 'success' = 'error') => {
      setNotification({ message, type });
      setTimeout(() => setNotification(null), 5000);
  };

  // Sponsor Config Local State (debounce or immediate)
  const [sponsorLoop, setSponsorLoop] = useState(state.sponsorConfig?.loopInterval || 5);

  // Curator Portal Password Local State
  const [curatorPassInput, setCuratorPassInput] = useState(state.curatorPassword || '');
  const [showCuratorPass, setShowCuratorPass] = useState(false);
  const [savingCuratorPass, setSavingCuratorPass] = useState(false);

  // High-Bid Purse Mini-Table Config Local State
  const [highBidThresholdInput, setHighBidThresholdInput] = useState<string>(String(state.highBidPurseThreshold ?? 30000));
  const [highBidCloseSecInput, setHighBidCloseSecInput] = useState<string>(String(state.highBidPurseCloseAfterSec ?? 8));
  const [highBidCloseAmountInput, setHighBidCloseAmountInput] = useState<string>(String(state.highBidPurseCloseAmount ?? 0));

  useEffect(() => {
    setHighBidThresholdInput(String(state.highBidPurseThreshold ?? 30000));
  }, [state.highBidPurseThreshold]);

  useEffect(() => {
    setHighBidCloseSecInput(String(state.highBidPurseCloseAfterSec ?? 8));
  }, [state.highBidPurseCloseAfterSec]);

  useEffect(() => {
    setHighBidCloseAmountInput(String(state.highBidPurseCloseAmount ?? 0));
  }, [state.highBidPurseCloseAmount]);

  useEffect(() => {
    setCuratorPassInput(state.curatorPassword || '');
  }, [state.curatorPassword]);

  const handleSaveCuratorPass = async (nextPass: string) => {
    if (!activeAuctionId) return;
    setSavingCuratorPass(true);
    try {
      const trimmed = nextPass.trim();
      await safeUpdateAuctionDoc(activeAuctionId, {
        curatorPassword: trimmed
      }, db);
      setCuratorPassInput(trimmed);
      showNotification(trimmed ? 'Curator password updated!' : 'Curator password removed (open access).', 'success');
    } catch (e: any) {
      showNotification(e?.message || 'Failed to update curator password.');
    } finally {
      setSavingCuratorPass(false);
    }
  };

  const getCuratorUrl = () => {
    const baseUrl = window.location.href.split('#')[0];
    return `${baseUrl}#/auction/${activeAuctionId}/curator`;
  };

  // Auto-fill price and leader when entering sell mode or when bid updates
  useEffect(() => {
      // 1. Determine Price
      if (state.currentBid !== null && state.currentBid > 0) {
          setFinalPrice(Number(state.currentBid));
      } else if (state.currentPlayerId) {
          // Fallback to Base Price if no bids
          const p = players.find(player => String(player.id) === String(state.currentPlayerId));
          if (p) setFinalPrice(getEffectiveBasePrice(p, state.categories));
      }

      // 2. Determine Team
      if (state.highestBidder) {
          setSelectedTeamId(String(state.highestBidder.id));
      } else if (!isSellingMode) {
          // Reset selection only if we aren't currently editing
          setSelectedTeamId('');
      }
  }, [state.currentBid, state.highestBidder, isSellingMode, state.currentPlayerId, players]);

  // Sync sponsor loop state
  useEffect(() => {
      if(state.sponsorConfig?.loopInterval) setSponsorLoop(state.sponsorConfig.loopInterval);
  }, [state.sponsorConfig]);

  const handleStart = async (specificId?: string) => {
      if (!hasPaidPlan) {
          showNotification(`Auction cannot be started: Free plan is limited to 2 teams. You have created ${teams.length} teams. Please purchase a plan to start the auction.`, "error");
          return;
      }

      if (teams.length === 0) {
          showNotification("Cannot start auction: No teams added. Please go back to Dashboard > Edit Auction > Teams to add teams.");
          return;
      }

      const availablePlayers = players.filter(p => p.status !== 'SOLD' && p.status !== 'UNSOLD');
      if (availablePlayers.length === 0 && !showUnsold) {
          showNotification("Cannot start auction: No more players available.");
          return;
      }

      setIsProcessing(true);
      // If restarting an unsold player, specificId will be passed.
      const hasNextPlayer = await startAuction(specificId);
      
      if (!hasNextPlayer && !showUnsold) {
          setConfirmAction({
              title: "Pool Empty",
              message: "No more players available in the pool. Do you want to MARK AUCTION AS COMPLETED?",
              onConfirm: async () => {
                  await endAuction();
                  setConfirmAction(null);
              }
          });
      } else {
          // Clear manual selection
          setManualPlayerId('');
          setSearchTerm('');
      }
      setIsProcessing(false);
  }

  const handleResetFull = async () => {
      setConfirmAction({
          title: "Reset Auction",
          message: "WARNING: This will reset the auction status to 'Not Started'. It will NOT remove sold players from teams. Proceed?",
          onConfirm: async () => {
              setIsProcessing(true);
              try {
                  await resetAuction();
              } catch (e) {
                  showNotification((e as Error).message);
              } finally {
                  setIsProcessing(false);
                  setConfirmAction(null);
              }
          }
      });
  }

  const handleResetPlayer = async () => {
      setConfirmAction({
          title: "Reset Player",
          message: "This will clear the current bid and timer for this player. Proceed?",
          onConfirm: async () => {
              setIsProcessing(true);
              try {
                  await resetCurrentPlayer();
              } catch (e) {
                  showNotification((e as Error).message);
              } finally {
                  setIsProcessing(false);
                  setConfirmAction(null);
              }
          }
      });
  }

  const handleCancelSelection = async () => {
      setConfirmAction({
          title: "Change Player",
          message: "Change Player? This will cancel the current round and allow you to select a different player.",
          onConfirm: async () => {
              setIsProcessing(true);
              try {
                  await undoPlayerSelection();
              } catch (e) {
                  showNotification((e as Error).message);
              } finally {
                  setIsProcessing(false);
                  setConfirmAction(null);
              }
          }
      });
  }

  const handleUndoLastAction = async () => {
      if (!lastAction) return;
      setConfirmAction({
          title: "Undo Action",
          message: `Undo ${lastAction.type} status for ${lastAction.name}? This will return them to the pool.`,
          onConfirm: async () => {
              setIsProcessing(true);
              try {
                  await correctPlayerSale(lastAction.playerId, null, 0); // null team, 0 price = reset to pool
                  setLastAction(null);
              } catch (e) {
                  console.error(e);
                  showNotification("Failed to undo action.");
              } finally {
                  setIsProcessing(false);
                  setConfirmAction(null);
              }
          }
      });
  }

  const handleResetSingleUnsold = async (playerId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      setConfirmAction({
          title: "Reset Unsold Player",
          message: "Bring this player back to pool (remove UNSOLD status)?",
          onConfirm: async () => {
              setIsProcessing(true);
              try {
                  await correctPlayerSale(playerId, null, 0);
              } catch (e) {
                  showNotification("Failed to reset player.");
              } finally {
                  setIsProcessing(false);
                  setConfirmAction(null);
              }
          }
      });
  }
  
  const copyOBSLink = (type: 'transparent' | 'green') => {
      if (!activeAuctionId) return;
      const baseUrl = window.location.href.split('#')[0];
      const route = type === 'green' ? 'obs-green' : 'obs-overlay';
      const url = `${baseUrl}#/${route}/${activeAuctionId}`;
      navigator.clipboard.writeText(url);
      showNotification("URL Copied to Clipboard!", "success");
  };
  
  const handleSellClick = () => {
      if (!hasPaidPlan) return;
      setIsSellingMode(true);
  };

  const cancelSell = () => {
      setIsSellingMode(false);
  };

  const confirmSell = async () => {
      if (!selectedTeamId) {
          showNotification("Please select a team to sell to.");
          return;
      }
      if (finalPrice <= 0) {
          showNotification("Price must be greater than 0.");
          return;
      }

      setIsProcessing(true);
      const pid = state.currentPlayerId ? String(state.currentPlayerId) : '';
      const pName = players.find(p => String(p.id) === pid)?.name || 'Player';

      try {
          await sellPlayer(selectedTeamId, finalPrice);
          setLastAction({ playerId: pid, type: 'SOLD', name: pName });
          setIsSellingMode(false);
          showNotification("Player sold successfully!", "success");
      } catch(e: any) {
          console.error(e);
          showNotification(e.message || "Failed to sell player. Check console.");
      } finally {
          setIsProcessing(false);
      }
  };

  const handlePass = async () => {
      if (!hasPaidPlan) return;
      setConfirmAction({
          title: "Mark Unsold",
          message: "Are you sure you want to mark this player as UNSOLD?",
          onConfirm: async () => {
              setIsProcessing(true);
              const pid = state.currentPlayerId ? String(state.currentPlayerId) : '';
              const pName = players.find(p => String(p.id) === String(pid))?.name || 'Player';
              try {
                  await passPlayer();
                  setLastAction({ playerId: String(pid), type: 'UNSOLD', name: pName });
              } catch (e) {
                  showNotification("Failed to mark unsold.");
              } finally {
                  setIsProcessing(false);
                  setConfirmAction(null);
              }
          }
      });
  };

  const handleQuickBid = async (teamId: string | number) => {
      if (!hasPaidPlan) return;
      try {
          await placeBid(teamId, nextBid);
      } catch (e) {
          console.error(e);
          // Optional: Show toast error
      }
  };

  const updateSponsorVisibility = (target: 'OBS' | 'PROJECTOR') => {
      const current = state.sponsorConfig || { showOnOBS: false, showOnProjector: false, loopInterval: 5 };
      const newConfig = {
          ...current,
          showOnOBS: target === 'OBS' ? !current.showOnOBS : current.showOnOBS,
          showOnProjector: target === 'PROJECTOR' ? !current.showOnProjector : current.showOnProjector
      };
      updateSponsorConfig(newConfig);
  };

  const projTickerActive = state.sponsorConfig?.showTickerOnProjector !== undefined
      ? state.sponsorConfig.showTickerOnProjector
      : !!state.sponsorConfig?.showHighlights;

  const obsTickerActive = state.sponsorConfig?.showTickerOnOBS !== undefined
      ? state.sponsorConfig.showTickerOnOBS
      : !!state.sponsorConfig?.showHighlights;

  const toggleScreenTicker = (target: 'PROJECTOR' | 'OBS') => {
      const current = state.sponsorConfig || { showOnOBS: false, showOnProjector: false, loopInterval: 5 };
      const currentProj = current.showTickerOnProjector !== undefined ? current.showTickerOnProjector : !!current.showHighlights;
      const currentObs = current.showTickerOnOBS !== undefined ? current.showTickerOnOBS : !!current.showHighlights;
      const nextProj = target === 'PROJECTOR' ? !currentProj : currentProj;
      const nextObs = target === 'OBS' ? !currentObs : currentObs;
      updateSponsorConfig({
          ...current,
          showTickerOnProjector: nextProj,
          showTickerOnOBS: nextObs,
          showHighlights: nextProj || nextObs
      });
  };

  const setFullscreenPhoto = async (target: 'PROJECTOR' | 'OBS' | 'BOTH', show: boolean) => {
      if (!activeAuctionId) return;
      const updates: Record<string, any> = {};
      if (target === 'PROJECTOR' || target === 'BOTH') updates.fullscreenPhotoProjector = show;
      if (target === 'OBS' || target === 'BOTH') updates.fullscreenPhotoOBS = show;
      try {
          await safeUpdateAuctionDoc(activeAuctionId, updates, db);
      } catch (e: any) {
          showNotification(e?.message || 'Failed to update fullscreen player photo.');
      }
  };

  const toggleAutoMode = async (target: 'PROJECTOR' | 'OBS') => {
      if (!activeAuctionId) return;
      const field = target === 'PROJECTOR' ? 'autoModeProjector' : 'autoModeOBS';
      const currentVal = target === 'PROJECTOR' ? !!state.autoModeProjector : !!state.autoModeOBS;
      try {
          await safeUpdateAuctionDoc(activeAuctionId, { [field]: !currentVal }, db);
      } catch (e: any) {
          showNotification(e?.message || 'Failed to toggle Auto Mode.');
      }
  };

  const saveHighBidPurseConfig = async (overrides?: Record<string, any>) => {
      if (!activeAuctionId) return;
      const threshold = Math.max(0, Number(highBidThresholdInput) || 0);
      const closeAfterSec = Math.max(2, Number(highBidCloseSecInput) || 8);
      const closeAmount = Math.max(0, Number(highBidCloseAmountInput) || 0);
      try {
          await safeUpdateAuctionDoc(activeAuctionId, {
              highBidPurseThreshold: threshold,
              highBidPurseCloseAfterSec: closeAfterSec,
              highBidPurseCloseAmount: closeAmount,
              ...(overrides || {})
          }, db);
      } catch (e: any) {
          showNotification(e?.message || 'Failed to update high-bid purse table settings.');
      }
  };

  const handleSponsorLoopChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      const val = Number(e.target.value);
      setSponsorLoop(val);
  };

  const saveSponsorLoop = () => {
      const current = state.sponsorConfig || { showOnOBS: false, showOnProjector: false, loopInterval: 5 };
      updateSponsorConfig({ ...current, loopInterval: sponsorLoop });
  };

  const selectedPlayerObj = players.find(p => p.id === manualPlayerId);
  const currentPlayer = state.currentPlayerId ? state.players.find(p => String(p.id) === String(state.currentPlayerId)) : null;

  const getControlButtons = () => {
      // Removed local isRoundActive definition as it's now in component scope
      const availablePlayersCount = players.filter(p => p.status !== 'SOLD' && p.status !== 'UNSOLD').length;
      const isStartDisabled = isProcessing || (state.status === AuctionStatus.NotStarted && (teams.length === 0 || availablePlayersCount === 0)) || !hasPaidPlan;
      const unsoldCount = players.filter(p => p.status === 'UNSOLD').length;

      // Finish Auction Option
      if (availablePlayersCount === 0 && state.status !== AuctionStatus.NotStarted && !isRoundActive) {
          return (
             <div className="space-y-4 animate-fade-in">
                 {unsoldCount > 0 && (
                     <div className={`p-4 rounded-2xl text-center shadow-inner border-2 ${isDark ? 'bg-blue-900/10 border-blue-500/30' : 'bg-blue-50 border-blue-200'}`}>
                        <h3 className={`font-black uppercase tracking-widest text-sm mb-2 ${isDark ? 'text-white' : 'text-gray-900'}`}>Unsold Players Available</h3>
                        <p className={`text-[10px] font-black uppercase tracking-tight mb-4 ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>There are {unsoldCount} unsold players. Do you want to bring them back into the bidding pool?</p>
                        <button 
                            onClick={async () => {
                                setConfirmAction({
                                    title: "Bring Back Unsold",
                                    message: `Bring back ${unsoldCount} unsold players to the pool?`,
                                    onConfirm: async () => {
                                        setIsProcessing(true);
                                        await resetUnsoldPlayers();
                                        setIsProcessing(false);
                                        setConfirmAction(null);
                                    }
                                });
                            }}
                            disabled={isProcessing}
                            className={`w-full font-black py-3 rounded-xl shadow-lg transition-all active:scale-95 flex items-center justify-center uppercase tracking-widest text-xs ${isDark ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-blue-600/20' : 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-600/20'}`}
                        >
                            {isProcessing ? <Loader2 className="mr-2 h-4 w-4 animate-spin"/> : <RotateCcw className="mr-2 h-4 w-4"/>}
                            BRING BACK UNSOLD ({unsoldCount})
                        </button>
                     </div>
                 )}
                 
                 <div className={`p-6 rounded-2xl text-center shadow-inner border-2 ${isDark ? 'bg-green-900/10 border-green-500/30' : 'bg-green-50 border-green-200'}`}>
                    <Trophy className={`w-12 h-12 mx-auto mb-3 drop-shadow-lg ${isDark ? 'text-accent' : 'text-amber-500'}`} />
                    <h3 className={`font-black uppercase tracking-widest text-lg mb-2 ${isDark ? 'text-white' : 'text-gray-900'}`}>Auction Completed!</h3>
                    <p className={`text-[10px] font-black uppercase tracking-tight mb-6 ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>All players have been auctioned. You can now finalize the event.</p>
                    <button 
                        onClick={async () => {
                            setConfirmAction({
                                title: "Finish Auction",
                                message: "Are you sure you want to finish the auction? This will enable the summary view for all users.",
                                onConfirm: async () => {
                                    setIsProcessing(true);
                                    await endAuction();
                                    setIsProcessing(false);
                                    setConfirmAction(null);
                                }
                            });
                        }}
                        disabled={isProcessing}
                        className={`w-full font-black py-4 rounded-xl shadow-lg transition-all active:scale-95 flex items-center justify-center uppercase tracking-[0.2em] text-xs ${isDark ? 'bg-green-600 hover:bg-green-500 text-white shadow-green-600/20' : 'bg-green-600 hover:bg-green-700 text-white shadow-green-600/20'}`}
                    >
                        {isProcessing ? <Loader2 className="mr-2 h-5 w-5 animate-spin"/> : "GENERATE SUMMARY & FINISH"}
                    </button>
                </div>
            </div>
          );
      }

      // 1. ACTIVE ROUND CONTROLS (SOLD / UNSOLD)
      if (isRoundActive) {
          if (isSellingMode) {
              return (
                  <div className={`p-4 rounded-2xl border-2 animate-fade-in space-y-4 transition-all duration-500 ${isDark ? 'bg-black/40 border-accent/20 shadow-accent/5' : 'bg-white border-blue-500/20 shadow-blue-600/10'}`}>
                      <div className={`flex items-center gap-2 mb-2 font-black uppercase tracking-widest text-xs border-b pb-2 ${isDark ? 'text-white border-accent/10' : 'text-gray-900 border-blue-500/10'}`}>
                          <Check className={`w-4 h-4 ${isDark ? 'text-accent' : 'text-blue-600'}`} /> Confirm Sale
                      </div>
                      
                      {/* Inline Form */}
                      <div>
                          <label className={`block text-[9px] uppercase font-black tracking-widest mb-1.5 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Sold To Team</label>
                          <div className={`grid grid-cols-2 gap-1.5 overflow-y-auto max-h-64 p-1.5 rounded-xl border ${isDark ? 'bg-zinc-900/50 border-accent/10' : 'bg-gray-50 border-blue-500/10'}`}>
                              {teams.map(t => (
                                  <button 
                                    key={t.id}
                                    type="button"
                                    onClick={() => setSelectedTeamId(String(t.id))}
                                    className={`px-2 py-2 rounded-lg text-[9px] font-black uppercase tracking-tighter border transition-all truncate ${selectedTeamId === String(t.id) 
                                        ? (isDark ? 'bg-accent text-zinc-950 border-accent' : 'bg-blue-600 text-white border-blue-600') 
                                        : (isDark ? 'bg-zinc-900 text-zinc-500 border-zinc-800 hover:text-white' : 'bg-white text-gray-500 border-gray-200 hover:text-blue-600')}`}
                                  >
                                      {t.name}
                                  </button>
                              ))}
                          </div>
                      </div>
                      
                      <div>
                          <label className={`block text-[9px] uppercase font-black tracking-widest mb-1.5 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Final Price</label>
                          <div className="relative">
                              <DollarSign className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 ${isDark ? 'text-accent' : 'text-blue-600'}`} />
                              <input 
                                type="number" 
                                value={finalPrice} 
                                onChange={(e) => setFinalPrice(Number(e.target.value))}
                                className={`w-full border-2 rounded-xl p-3 pl-10 text-sm font-black tabular-nums transition-all outline-none ${isDark ? 'bg-zinc-900 border-accent/20 text-white focus:border-accent' : 'bg-white border-blue-500/20 text-gray-900 focus:border-blue-500'}`}
                              />
                          </div>
                      </div>

                      <div className="flex gap-3 pt-2">
                          <button 
                            onClick={cancelSell}
                            className={`flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all active:scale-95 ${isDark ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                          >
                              Cancel
                          </button>
                          <button 
                            onClick={confirmSell}
                            disabled={isProcessing}
                            className={`flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest shadow-lg flex items-center justify-center transition-all active:scale-95 ${isDark ? 'bg-accent text-zinc-950 hover:bg-white shadow-accent/20' : 'bg-blue-600 text-white hover:bg-blue-700 shadow-blue-600/20'}`}
                          >
                              {isProcessing ? <Loader2 className="w-4 h-4 animate-spin"/> : 'Confirm'}
                          </button>
                      </div>
                  </div>
              );
          }

          return (
              <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2.5">
                      <button 
                        onClick={handleSellClick}
                        disabled={isProcessing || !hasPaidPlan}
                        className={`flex items-center justify-center gap-2 font-black py-3 px-3 rounded-xl transition-all shadow-lg active:scale-95 ${isDark 
                            ? 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400 shadow-emerald-500/15' 
                            : 'bg-green-600 text-white hover:bg-green-700 shadow-green-600/15'} 
                            disabled:bg-zinc-800 disabled:text-zinc-600 disabled:cursor-not-allowed`}
                      >
                          {isProcessing ? <Loader2 className="h-4 w-4 animate-spin"/> : <Check className="h-4 w-4 stroke-[2.5]"/>}
                          <span className="text-xs uppercase tracking-[0.18em]">{isProcessing ? 'SELLING...' : 'SOLD'}</span>
                      </button>
                      <button 
                        onClick={handlePass}
                        disabled={isProcessing || !hasPaidPlan}
                        className={`flex items-center justify-center gap-2 font-black py-3 px-3 rounded-xl transition-all shadow-lg active:scale-95 ${isDark 
                            ? 'bg-red-500 text-white hover:bg-red-400 shadow-red-500/15' 
                            : 'bg-red-600 text-white hover:bg-red-700 shadow-red-600/15'} 
                            disabled:bg-zinc-800 disabled:text-zinc-600 disabled:cursor-not-allowed`}
                      >
                          {isProcessing ? <Loader2 className="h-4 w-4 animate-spin"/> : <X className="h-4 w-4 stroke-[2.5]"/>}
                          <span className="text-xs uppercase tracking-[0.18em]">UNSOLD</span>
                      </button>
                  </div>
                  {/* Inline Cancel / Change Player Button */}
                  <button 
                    onClick={handleCancelSelection} 
                    disabled={isProcessing}
                    className={`w-full flex items-center justify-center font-black py-2 rounded-xl text-[9px] uppercase tracking-[0.2em] transition-all shadow-sm active:scale-95 ${isDark ? 'bg-zinc-800/90 text-zinc-300 hover:bg-zinc-700 hover:text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                  >
                      <Undo2 className="w-3.5 h-3.5 mr-2" /> Change Player / Cancel Round
                  </button>
              </div>
          );
      }

      // 2. NEXT PLAYER SELECTION (Fully Inline Options)
      if (playerSelectionMode === 'MANUAL') {
           let availablePlayers = players.filter(p => p.status !== 'SOLD' && p.status !== 'UNSOLD');
           if (showUnsold) {
               const unsoldList = players.filter(p => p.status === 'UNSOLD');
               availablePlayers = [...availablePlayers, ...unsoldList];
           }
           
           availablePlayers.sort((a, b) => a.name.localeCompare(b.name));

           const filteredPlayers = availablePlayers.filter(p => 
               p.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
               p.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
               (p as any).playerNumber?.toString().includes(searchTerm)
           );

           return (
               <div className={`p-4 rounded-2xl border-2 space-y-4 transition-all duration-500 ${isDark ? 'bg-black/40 border-accent/20' : 'bg-white border-blue-500/20'}`}>
                   <div>
                       <div className="flex justify-between items-center mb-2">
                           <label className={`block text-[9px] uppercase font-black tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Select Next Player</label>
                           <label className={`flex items-center text-[9px] font-black uppercase tracking-widest cursor-pointer ${isDark ? 'text-accent' : 'text-blue-600'}`}>
                               <input type="checkbox" checked={showUnsold} onChange={(e) => setShowUnsold(e.target.checked)} className={`mr-2 rounded-sm ${isDark ? 'accent-accent' : 'accent-blue-600'}`} />
                               Include Unsold
                           </label>
                       </div>
                       
                       {/* Inline Search Input */}
                       <div className="relative mb-3">
                           <Search className={`absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ${isDark ? 'text-zinc-600' : 'text-gray-400'}`} />
                           <input 
                                type="text"
                                className={`w-full border-2 rounded-xl p-2.5 pl-10 text-xs font-black uppercase tracking-tight transition-all outline-none ${isDark ? 'bg-zinc-900 border-accent/10 text-white focus:border-accent' : 'bg-gray-50 border-blue-500/10 text-gray-900 focus:border-blue-500'}`}
                                placeholder="Search player name..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                           />
                       </div>

                       {/* Options listed directly as per instructions */}
                       <div className={`max-h-52 overflow-y-auto border-2 rounded-xl custom-scrollbar mb-3 ${isDark ? 'bg-zinc-900/50 border-accent/10' : 'bg-gray-50 border-blue-500/10'}`}>
                            {filteredPlayers.length > 0 ? filteredPlayers.map(p => (
                                <div 
                                    key={p.id}
                                    onClick={() => setManualPlayerId(String(p.id))}
                                    className={`p-3 text-[10px] cursor-pointer border-b last:border-0 transition-all ${manualPlayerId === String(p.id) 
                                        ? (isDark ? 'bg-accent/20 text-accent font-black border-accent/30' : 'bg-blue-50 text-blue-600 font-black border-blue-200') 
                                        : (isDark ? 'text-zinc-400 border-accent/5 hover:bg-accent/5' : 'text-gray-600 border-blue-500/5 hover:bg-blue-50/50')}`}
                                >
                                    <div className="flex justify-between items-center">
                                        <div className="flex items-center gap-2">
                                            {!(state.hidePlayerNumbers || state.draftBoardState?.hidePlayerNumbers) && (
                                                <span className={`px-1.5 py-0.5 rounded-md border text-[8px] font-black ${isDark ? 'bg-zinc-800 border-zinc-700 text-accent' : 'bg-blue-50 border-blue-100 text-blue-600'}`}>
                                                    #{(p as any).playerNumber || '-'}
                                                </span>
                                            )}
                                            <span className="uppercase tracking-tight">{p.name} <span className={`opacity-60 text-[8px] ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>({p.category})</span></span>
                                        </div>
                                        <span className="font-black tabular-nums">₹{getEffectiveBasePrice(p, state.categories).toLocaleString()}</span>
                                    </div>
                                    {p.status === 'UNSOLD' && <span className={`text-[8px] font-black uppercase tracking-[0.2em] mt-1 block ${isDark ? 'text-red-400' : 'text-red-600'}`}>Unsold</span>}
                                </div>
                            )) : (
                                <div className={`p-6 text-center text-[10px] font-black uppercase tracking-widest italic ${isDark ? 'text-zinc-600' : 'text-gray-400'}`}>No players found</div>
                            )}
                       </div>
                   </div>

                   <button 
                     onClick={() => handleStart(manualPlayerId)} 
                     disabled={isStartDisabled || !manualPlayerId}
                     className={`w-full flex items-center justify-center font-black py-4 px-4 rounded-xl transition-all shadow-xl active:scale-95 uppercase tracking-[0.2em] text-xs
                         ${isStartDisabled || !manualPlayerId
                             ? (isDark ? 'bg-zinc-800 text-zinc-600 cursor-not-allowed' : 'bg-gray-100 text-gray-400 cursor-not-allowed') 
                             : (isDark ? 'bg-accent text-zinc-950 hover:bg-white shadow-accent/20' : 'bg-blue-600 text-white hover:bg-blue-700 shadow-blue-600/20')}`
                     }
                   >
                       {isProcessing ? <Loader2 className="mr-2 h-5 w-5 animate-spin"/> : <Play className="mr-2 h-5 w-5"/>} 
                       {manualPlayerId && players.find(p => String(p.id) === manualPlayerId)?.status === 'UNSOLD' ? 'Re-Auction Player' : 'Start Bidding'}
                   </button>
               </div>
           );
      }

      // AUTO MODE
      return (
          <button 
            onClick={() => handleStart()} 
            disabled={isStartDisabled}
            className={`w-full flex items-center justify-center font-black py-5 px-4 rounded-2xl transition-all shadow-xl active:scale-95 uppercase tracking-[0.2em] text-sm
                ${isStartDisabled 
                    ? (isDark ? 'bg-zinc-800 text-zinc-600 cursor-not-allowed' : 'bg-gray-100 text-gray-400 cursor-not-allowed') 
                    : (isDark ? 'bg-accent text-zinc-950 hover:bg-white shadow-accent/20' : 'bg-blue-600 text-white hover:bg-blue-700 shadow-blue-600/20')}`
            }
          >
              {isProcessing ? <Loader2 className="mr-2 h-5 w-5 animate-spin"/> : <Shuffle className="mr-2 h-5 w-5"/>} 
              {state.status === AuctionStatus.NotStarted ? 'Start Auction (Auto Random)' : 'Next Random Player'}
          </button>
      );
  }

  // --- RENDER QUICK BID BUTTONS (Full-Frame Aligned Grid) ---
  const renderQuickBidButtons = () => {
        if (!isRoundActive || isSellingMode || !hasPaidPlan) return null;

        const gridColumnsClass = teams.length > 16 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2';
        const buttonDensityClass =
            teams.length <= 8
                ? 'min-h-[64px] px-3 py-3'
                : teams.length <= 12
                ? 'min-h-[58px] px-3 py-2.5'
                : 'min-h-[50px] px-2.5 py-2';

        return (
            <div className="flex-1 min-h-0 flex flex-col">
                <div className={`text-[10px] font-black uppercase tracking-[0.2em] mb-2 flex items-center justify-between shrink-0 ${isDark ? 'text-zinc-300' : 'text-gray-600'}`}>
                    <span className="flex items-center gap-1.5">
                        <Zap className={`w-3.5 h-3.5 ${isDark ? 'text-amber-400' : 'text-blue-600'}`} />
                        <span>Quick Bids</span>
                        <span className={`${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>·</span>
                        <span className={`tabular-nums ${isDark ? 'text-emerald-400' : 'text-blue-600'}`}>Next ₹{nextBid}</span>
                    </span>
                    <span className={`text-[9px] font-bold uppercase tracking-wider tabular-nums ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>{teams.length} Teams</span>
                </div>
                <div className={`grid ${gridColumnsClass} gap-2 content-start flex-1 min-h-0`}>
                    {teams.map(team => {
                        let allowed = true;
                        let reason = '';
                        const isLeading = state.highestBidder?.id === team.id;
                        const maxBidResult = currentPlayer ? calculateMaxBid(team, state, currentPlayer) : null;
                        const maxPossibleBid = maxBidResult ? (state.unlimitedPurse ? team.budget : Math.max(0, Math.floor(maxBidResult.maxBid))) : team.budget;

                        if (team.budget < nextBid) { allowed = false; reason = 'NO FUNDS'; }
                        else if (isLeading) { allowed = false; reason = 'LEADING'; }
                        else if ((team.players || []).length >= (maxPlayersPerTeam || 25)) { allowed = false; reason = 'FULL'; }
                        else if (currentPlayer) {
                            if (currentPlayer.category) {
                                const catConfig = categories.find(c => c.name?.toLowerCase().trim() === currentPlayer.category?.toLowerCase().trim());
                                if (catConfig && catConfig.maxPerTeam > 0) {
                                    const playersList = team.players || [];
                                    const count = playersList.filter(p => p.category?.toLowerCase().trim() === currentPlayer.category?.toLowerCase().trim()).length;
                                    if (count >= catConfig.maxPerTeam) { allowed = false; reason = 'CAT LIMIT'; }
                                }
                            }
                            if (allowed && maxBidResult && !maxBidResult.allowBid) {
                                allowed = false;
                                reason = maxBidResult.reason || 'LIMIT HIT';
                            } else if (allowed && nextBid > maxPossibleBid) {
                                allowed = false;
                                reason = 'MAX BID';
                            }
                        }

                        return (
                            <button
                                key={team.id}
                                type="button"
                                onClick={() => handleQuickBid(team.id)}
                                disabled={!allowed || isProcessing}
                                className={`
                                    h-full ${buttonDensityClass} flex items-center justify-between gap-2 rounded-xl border text-left transition-all duration-150 relative group shadow-sm
                                    ${allowed
                                        ? (isDark
                                            ? 'bg-zinc-900/90 border-zinc-700/70 hover:border-emerald-400 hover:bg-emerald-950/30 active:scale-[0.98]'
                                            : 'bg-white border-gray-200 hover:border-blue-600 hover:bg-blue-50/70 active:scale-[0.98]')
                                        : isLeading
                                            ? (isDark
                                                ? 'bg-amber-500/15 border-amber-400/70 cursor-default shadow-amber-500/10'
                                                : 'bg-amber-50 border-amber-400 cursor-default shadow-amber-500/10')
                                            : (isDark
                                                ? 'bg-zinc-900/40 border-zinc-800/60 opacity-45 cursor-not-allowed'
                                                : 'bg-gray-100 border-gray-200 opacity-55 cursor-not-allowed')}
                                `}
                            >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <div className={`w-8 h-8 rounded-lg border p-0.5 shadow-inner flex items-center justify-center shrink-0 ${isDark ? 'bg-black/80 border-zinc-700' : 'bg-gray-50 border-gray-200'}`}>
                                        {team.logoUrl ? (
                                            <MediaImage src={team.logoUrl} className="max-w-full max-h-full object-contain" alt={team.name} />
                                        ) : (
                                            <span className={`text-xs font-black ${isDark ? 'text-amber-400' : 'text-blue-600'}`}>{team.name.charAt(0)}</span>
                                        )}
                                    </div>
                                    <div className="flex flex-col min-w-0 flex-1">
                                        <span className={`text-[11px] font-black uppercase tracking-tight truncate leading-tight ${isDark ? 'text-white' : 'text-gray-900'}`}>{team.name}</span>
                                        <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-bold tabular-nums leading-none">
                                            <span className={`${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>₹{team.budget}</span>
                                            <span aria-hidden="true" className={`${isDark ? 'text-zinc-600' : 'text-gray-300'}`}>·</span>
                                            <span className={`${isDark ? 'text-amber-300/90' : 'text-blue-700'}`}>
                                                Max ₹{maxPossibleBid}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                
                                <div className="shrink-0">
                                    {isLeading ? (
                                        <span className={`inline-flex items-center justify-center min-w-[52px] text-[9px] font-black uppercase tracking-wider px-2 py-1.5 rounded-lg border ${isDark ? 'bg-amber-400 text-zinc-950 border-amber-300' : 'bg-amber-500 text-white border-amber-500'}`}>
                                            LEAD
                                        </span>
                                    ) : !allowed ? (
                                        <span className={`inline-flex items-center justify-center text-[8px] font-black uppercase tracking-wider px-1.5 py-1 rounded-md ${isDark ? 'bg-red-950/60 text-red-300 border border-red-500/20' : 'bg-red-50 text-red-600 border border-red-200'}`}>
                                            {reason}
                                        </span>
                                    ) : (
                                        <span className={`inline-flex items-center justify-center min-w-[46px] text-[11px] font-black tabular-nums px-2.5 py-1.5 rounded-lg border transition-colors ${isDark ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300 group-hover:bg-emerald-500 group-hover:text-zinc-950 group-hover:border-emerald-400' : 'bg-blue-50 border-blue-200 text-blue-700 group-hover:bg-blue-600 group-hover:text-white group-hover:border-blue-600'}`}>
                                            +{nextBid}
                                        </span>
                                    )}
                                </div>
                            </button>
                        );
                    })}
                </div>
            </div>
        );
  };


  return (
    <div className={`p-3 lg:p-4 rounded-[2rem] shadow-2xl h-full flex flex-col border-4 relative transition-all duration-500 overflow-hidden min-h-0 ${isDark ? 'bg-secondary border-accent/20 shadow-accent/5' : 'bg-white border-blue-500/20 shadow-blue-600/10'}`}>

      {/* Plan Warning if not paid */}
      {!hasPaidPlan ? (
        <div className={`mb-2 p-2.5 rounded-xl border shrink-0 animate-pulse ${isDark ? 'bg-red-900/10 border-red-500/30' : 'bg-red-50 border-red-200'}`}>
          <div className="flex items-center gap-2 text-red-500 mb-1">
            <ShieldAlert className="w-4 h-4" />
            <h3 className="font-black uppercase tracking-wider text-[10px]">Free Limit Reached</h3>
          </div>
          <p className={`text-[9px] font-black uppercase tracking-tight mb-2 leading-tight ${isDark ? 'text-zinc-400' : 'text-gray-600'}`}>
            Upgrade to start bidding with {teams.length} teams.
          </p>
          <button
            onClick={() => navigate(`/admin?upgrade=${activeAuctionId}`)}
            className={`w-full font-black py-2 rounded-lg text-[9px] uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all shadow-md ${isDark ? 'bg-red-600 hover:bg-red-500 text-white' : 'bg-red-600 hover:bg-red-700 text-white'}`}
          >
            <CreditCard className="w-3.5 h-3.5" /> Purchase Plan
          </button>
        </div>
      ) : null}

      {/* Header: Title + Dashboard link */}
      <div className={`flex justify-between items-center mb-2 pb-2 border-b shrink-0 ${isDark ? 'border-accent/10' : 'border-blue-500/10'}`}>
        <div className="flex items-center gap-2">
          <h2 className={`text-base lg:text-lg font-black uppercase tracking-tighter italic leading-none ${isDark ? 'advaya-text' : 'text-gray-900'}`}>Auctioneer</h2>
          <span className={`text-[8px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full ${isDark ? 'bg-accent/10 text-accent' : 'bg-blue-100 text-blue-700'}`}>Cockpit</span>
          
          {/* Quick Highlighter Color Switcher */}
          <div className="flex items-center gap-1 ml-1.5 pl-1.5 border-l border-white/10" title="Selected Section Highlighter Color">
            {[
              { id: 'purple', bg: 'bg-purple-600', label: 'Purple' },
              { id: 'blue', bg: 'bg-blue-600', label: 'Royal Blue' },
              { id: 'amber', bg: 'bg-amber-500', label: 'Gold Amber' },
              { id: 'cyan', bg: 'bg-cyan-400', label: 'Cyan' },
              { id: 'emerald', bg: 'bg-emerald-500', label: 'Emerald' },
              { id: 'rose', bg: 'bg-rose-500', label: 'Rose Red' }
            ].map(c => (
              <button
                key={c.id}
                type="button"
                onClick={() => setHighlighter(c.id)}
                className={`w-3 h-3 rounded-full ${c.bg} transition-all cursor-pointer ${
                  highlighterColor === c.id 
                    ? 'ring-2 ring-white scale-125 shadow-md shadow-white/30' 
                    : 'opacity-40 hover:opacity-100 hover:scale-110'
                }`}
                title={`Highlighter: ${c.label}`}
              />
            ))}
          </div>
        </div>
        <button onClick={() => navigate('/admin')} className={`text-[9px] font-black uppercase tracking-widest flex items-center transition-colors ${isDark ? 'text-zinc-500 hover:text-accent' : 'text-gray-400 hover:text-blue-600'}`}>
          <ArrowLeft className="w-3 h-3 mr-1" /> Dashboard
        </button>
      </div>

      {/* Segmented Mode Tabs: Bidding | Broadcast | Squads */}
      <div className={`grid grid-cols-3 p-1 rounded-xl border mb-2 shrink-0 ${isDark ? 'bg-zinc-900/80 border-accent/10' : 'bg-gray-100 border-blue-500/10'}`}>
        <button
          type="button"
          onClick={() => setPanelView('BIDDING')}
          className={`py-1.5 px-2 rounded-lg text-[9px] font-black uppercase tracking-wider flex items-center justify-center gap-1 transition-all ${
            panelView === 'BIDDING'
              ? getSectionHighlighterStyle()
              : (isDark ? 'text-zinc-500 hover:text-white' : 'text-gray-500 hover:text-blue-600')
          }`}
        >
          <Zap className="w-3 h-3" /> Live Bidding
        </button>
        <button
          type="button"
          onClick={() => setPanelView('BROADCAST')}
          className={`py-1.5 px-2 rounded-lg text-[9px] font-black uppercase tracking-wider flex items-center justify-center gap-1 transition-all ${
            panelView === 'BROADCAST'
              ? getSectionHighlighterStyle()
              : (isDark ? 'text-zinc-500 hover:text-white' : 'text-gray-500 hover:text-blue-600')
          }`}
        >
          <Cast className="w-3 h-3" /> Broadcast
        </button>
        <button
          type="button"
          onClick={() => setPanelView('TEAMS')}
          className={`py-1.5 px-2 rounded-lg text-[9px] font-black uppercase tracking-wider flex items-center justify-center gap-1 transition-all ${
            panelView === 'TEAMS'
              ? getSectionHighlighterStyle()
              : (isDark ? 'text-zinc-500 hover:text-white' : 'text-gray-500 hover:text-blue-600')
          }`}
        >
          <Users className="w-3 h-3" /> Squads ({teams.length})
        </button>
      </div>

      {/* Top Quick Bar (ALWAYS accessible across all tabs): Cast, Monitor, Spin Wheel, Bidding ON/OFF */}
      <div className={`flex flex-wrap gap-1.5 items-center justify-between rounded-xl p-1.5 mb-2 border shrink-0 ${isDark ? 'bg-primary/50 border-accent/10' : 'bg-gray-50 border-blue-500/10'}`}>
        <div className="flex items-center gap-1">
          <button
            onClick={(e) => { e.stopPropagation(); copyOBSLink('transparent'); }}
            className={`p-1.5 rounded-lg border transition-all ${isDark ? 'bg-zinc-900 border-accent/20 text-accent hover:bg-accent hover:text-zinc-950' : 'bg-white border-blue-500/20 text-blue-600 hover:bg-blue-600 hover:text-white'}`}
            title="Copy OBS Transparent Link"
          >
            <Cast className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); copyOBSLink('green'); }}
            className={`p-1.5 rounded-lg border transition-all ${isDark ? 'bg-zinc-900 border-accent/20 text-accent hover:bg-accent hover:text-zinc-950' : 'bg-white border-blue-500/20 text-blue-600 hover:bg-blue-600 hover:text-white'}`}
            title="Copy Projector View Link"
          >
            <Monitor className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setShowWheelModal(true); }}
            className={`px-2.5 py-1 rounded-lg border text-[9px] font-black uppercase tracking-wider transition-all flex items-center gap-1 shadow-sm active:scale-95 ${
              state.spinWheelState?.isActive
                ? 'bg-amber-500 text-black border-amber-400 shadow-amber-500/30 animate-pulse'
                : (isDark ? 'bg-amber-500/10 border-amber-500/30 text-amber-400 hover:bg-amber-500 hover:text-black' : 'bg-amber-50 border-amber-300 text-amber-700 hover:bg-amber-500 hover:text-black')
            }`}
            title="Spinning Wheel"
          >
            <Shuffle className="w-3 h-3" />
            <span>Spin Wheel</span>
            {state.spinWheelState?.isActive && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
            )}
          </button>
        </div>

        {/* Bidding Status ON/OFF */}
        <div className={`flex rounded-lg p-0.5 border ${isDark ? 'bg-zinc-900 border-accent/10' : 'bg-white border-blue-500/10'}`}>
          <button
            onClick={() => updateBiddingStatus('ON')}
            disabled={!hasPaidPlan}
            className={`px-2.5 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest transition-all flex items-center ${biddingStatus === 'ON'
                ? 'bg-accent text-primary shadow-sm'
                : (isDark ? 'text-zinc-600 hover:text-zinc-400' : 'text-gray-400 hover:text-gray-600')}`}
          >
            <Unlock className="w-2.5 h-2.5 mr-1" /> ON
          </button>
          <button
            onClick={() => updateBiddingStatus('PAUSED')}
            className={`px-2.5 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest transition-all flex items-center ${biddingStatus !== 'ON'
                ? 'bg-accent text-primary shadow-sm'
                : (isDark ? 'text-zinc-600 hover:text-zinc-400' : 'text-gray-400 hover:text-gray-600')}`}
          >
            <Lock className="w-2.5 h-2.5 mr-1" /> OFF
          </button>
        </div>
      </div>

      {/* NOTIFICATION BANNER */}
      {notification && (
        <div className={`fixed top-6 right-6 z-[100] p-4 rounded-2xl shadow-2xl border-2 animate-slide-in flex items-center gap-3 max-w-md ${notification.type === 'error' ? 'bg-red-900/90 border-red-500 text-white backdrop-blur-md' : 'bg-green-900/90 border-green-500 text-white backdrop-blur-md'}`}>
          {notification.type === 'error' ? <AlertOctagon className="w-5 h-5 text-red-400" /> : <CheckCircle className="w-5 h-5 text-green-400" />}
          <span className="text-xs font-black uppercase tracking-tight">{notification.message}</span>
          <button onClick={() => setNotification(null)} className="ml-auto hover:scale-110 transition-transform"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* CONFIRMATION MODAL */}
      {confirmAction && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-6 bg-black/80 backdrop-blur-md animate-fade-in">
          <div className={`border-4 rounded-[2.5rem] p-6 max-w-md w-full shadow-2xl transition-all duration-500 ${isDark ? 'bg-secondary border-accent/30 shadow-accent/10' : 'bg-white border-blue-500/30 shadow-blue-600/10'}`}>
            <div className={`flex items-center gap-3 mb-4 ${isDark ? 'text-accent' : 'text-amber-500'}`}>
              <AlertTriangle className="w-6 h-6" />
              <h3 className="text-xl font-black uppercase tracking-tighter italic">{confirmAction.title}</h3>
            </div>
            <p className={`text-xs font-bold mb-6 leading-relaxed ${isDark ? 'text-zinc-400' : 'text-gray-600'}`}>{confirmAction.message}</p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmAction(null)}
                className={`flex-1 py-3 rounded-xl font-black uppercase tracking-widest text-[10px] transition-all active:scale-95 ${isDark ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
              >
                Cancel
              </button>
              <button
                onClick={confirmAction.onConfirm}
                className={`flex-1 py-3 rounded-xl font-black uppercase tracking-widest text-[10px] shadow-lg transition-all active:scale-95 ${isDark ? 'bg-accent text-zinc-950 hover:bg-white shadow-accent/20' : 'bg-amber-500 text-white hover:bg-amber-600 shadow-amber-500/20'}`}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MAIN TAB CONTENT */}
      {panelView === 'BIDDING' && (
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1 flex flex-col gap-2.5">
          <div className="space-y-2 shrink-0">
            {/* Quick 1-click View Override Bar on Projector/OBS */}
            <div className={`flex items-center justify-between px-2 py-1 rounded-xl border ${isDark ? 'bg-zinc-900/50 border-accent/10' : 'bg-gray-50 border-blue-500/10'}`}>
              <span className={`text-[8px] font-black uppercase tracking-wider ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Projector View:</span>
              <div className="flex items-center gap-1">
                {['NONE', 'PURSES', 'TOP_5', 'UNSOLD'].map(v => (
                  <button
                    key={v}
                    onClick={() => setAdminView(v === 'NONE' ? null : { type: v as any })}
                    className={`px-2 py-0.5 rounded-md text-[7px] font-black uppercase tracking-widest transition-all ${
                      (!state.adminViewOverride && v === 'NONE') || (state.adminViewOverride?.type === v)
                        ? getPillHighlighterStyle()
                        : (isDark ? 'text-zinc-500 hover:text-white bg-zinc-800/60' : 'text-gray-500 hover:text-blue-600 bg-white border border-gray-200')
                    }`}
                  >
                    {v.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>

            {/* Quick Fullscreen Player Photo (Show / Hide) + Auto Mode Strip */}
            <div className={`flex flex-wrap items-center justify-between gap-1.5 px-2 py-1.5 rounded-xl border ${isDark ? 'bg-zinc-900/50 border-accent/10' : 'bg-gray-50 border-blue-500/10'}`}>
              <div className="flex items-center gap-1 min-w-0">
                <ImageIcon className={`w-3 h-3 shrink-0 ${isDark ? 'text-cyan-400' : 'text-blue-600'}`} />
                <span className={`text-[8px] font-black uppercase tracking-wider ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>Photo Fullscreen:</span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!currentPlayer}
                  onClick={() => setFullscreenPhoto('PROJECTOR', !state.fullscreenPhotoProjector)}
                  className={`px-1.5 py-0.5 rounded-md text-[7px] font-black uppercase tracking-wider border transition-all disabled:opacity-35 ${
                    state.fullscreenPhotoProjector
                      ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                      : (isDark ? 'bg-zinc-800/70 text-zinc-400 border-zinc-700 hover:text-white' : 'bg-white text-gray-600 border-gray-200')
                  }`}
                  title="Toggle Fullscreen Player Photo on Projector"
                >
                  Proj {state.fullscreenPhotoProjector ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  disabled={!currentPlayer}
                  onClick={() => setFullscreenPhoto('OBS', !state.fullscreenPhotoOBS)}
                  className={`px-1.5 py-0.5 rounded-md text-[7px] font-black uppercase tracking-wider border transition-all disabled:opacity-35 ${
                    state.fullscreenPhotoOBS
                      ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                      : (isDark ? 'bg-zinc-800/70 text-zinc-400 border-zinc-700 hover:text-white' : 'bg-white text-gray-600 border-gray-200')
                  }`}
                  title="Toggle Fullscreen Player Photo on OBS"
                >
                  OBS {state.fullscreenPhotoOBS ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  disabled={!currentPlayer}
                  onClick={() => setFullscreenPhoto('BOTH', true)}
                  className="px-2 py-0.5 rounded-md text-[7px] font-black uppercase tracking-wider bg-cyan-500 hover:bg-cyan-400 text-slate-950 border border-cyan-300 transition-all disabled:opacity-35 flex items-center gap-0.5"
                  title="Show current player photo fullscreen on Projector & OBS"
                >
                  <Maximize2 className="w-2.5 h-2.5" /> Show
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenPhoto('BOTH', false)}
                  disabled={!state.fullscreenPhotoProjector && !state.fullscreenPhotoOBS}
                  className={`px-2 py-0.5 rounded-md text-[7px] font-black uppercase tracking-wider border transition-all flex items-center gap-0.5 disabled:opacity-35 ${
                    (state.fullscreenPhotoProjector || state.fullscreenPhotoOBS)
                      ? 'bg-rose-600 hover:bg-rose-500 text-white border-rose-400'
                      : (isDark ? 'bg-zinc-800/70 text-zinc-500 border-zinc-700' : 'bg-white text-gray-400 border-gray-200')
                  }`}
                  title="Hide fullscreen player photo on Projector & OBS"
                >
                  <Minimize2 className="w-2.5 h-2.5" /> Hide
                </button>
              </div>
            </div>

            {/* UNDO BANNER */}
            {lastAction && (
              <div className={`border-l-4 p-2 rounded-xl shadow-md flex justify-between items-center animate-fade-in ${isDark ? 'bg-amber-900/20 border-amber-500 text-amber-200' : 'bg-amber-50 border-amber-500 text-amber-900'}`}>
                <div className="flex items-center text-[9px] font-bold uppercase tracking-tight">
                  <AlertOctagon className="w-3.5 h-3.5 mr-1.5 text-amber-500 shrink-0" />
                  <span>Marked <b className={isDark ? 'text-white' : 'text-black'}>{lastAction.name}</b> as <b className={isDark ? 'text-white' : 'text-black'}>{lastAction.type}</b></span>
                </div>
                <div className="flex gap-1.5">
                  <button
                    onClick={handleUndoLastAction}
                    disabled={isProcessing}
                    className="font-black px-2 py-0.5 rounded-md uppercase tracking-wider text-[8px] bg-amber-600 hover:bg-amber-500 text-white shadow-sm"
                  >
                    Undo
                  </button>
                  <button onClick={() => setLastAction(null)} className="hover:scale-110 transition-transform"><X className="w-3 h-3" /></button>
                </div>
              </div>
            )}

            {/* ACTION BUTTONS (SOLD / UNSOLD / CANCEL / NEXT PLAYER) */}
            <div className="shrink-0">
              {getControlButtons()}
            </div>
          </div>

          {/* QUICK BIDS: expands to use all remaining frame space */}
          {isRoundActive && !isSellingMode && hasPaidPlan && (
            <div className="flex-1 min-h-0 flex flex-col">
              {renderQuickBidButtons()}
            </div>
          )}

          {/* BOTTOM BAR: SELECTION MODE & RESETS */}
          <div className="mt-auto pt-1.5 border-t space-y-1.5 shrink-0 border-white/5">
            <div className={`rounded-xl p-1.5 flex justify-between items-center border ${isDark ? 'bg-primary/40 border-accent/10' : 'bg-gray-50 border-blue-500/10'}`}>
              <span className={`text-[8px] font-black uppercase tracking-widest ml-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Selection Mode</span>
              <div className={`flex p-0.5 rounded-lg border ${isDark ? 'bg-zinc-900 border-accent/10' : 'bg-white border-blue-500/10'}`}>
                <button
                  onClick={playerSelectionMode !== 'MANUAL' ? toggleSelectionMode : undefined}
                  className={`px-2.5 py-0.5 rounded-md text-[8px] font-black uppercase tracking-wider transition-all ${playerSelectionMode === 'MANUAL'
                      ? getPillHighlighterStyle()
                      : (isDark ? 'text-zinc-600 hover:text-zinc-400' : 'text-gray-400 hover:text-gray-600')}`}
                >
                  Manual
                </button>
                <button
                  onClick={playerSelectionMode !== 'AUTO' ? toggleSelectionMode : undefined}
                  className={`px-2.5 py-0.5 rounded-md text-[8px] font-black uppercase tracking-wider transition-all ${playerSelectionMode === 'AUTO'
                      ? getPillHighlighterStyle()
                      : (isDark ? 'text-zinc-600 hover:text-zinc-400' : 'text-gray-400 hover:text-gray-600')}`}
                >
                  Auto
                </button>
              </div>
            </div>

            {!isSellingMode && (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  onClick={handleResetPlayer}
                  disabled={isProcessing || !state.currentPlayerId}
                  className={`flex items-center justify-center gap-1 font-black py-1.5 rounded-lg transition-all active:scale-95 uppercase tracking-widest text-[8px] ${isDark ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'} disabled:opacity-30`}
                  title="Clears bids for current player only"
                >
                  <RotateCcw className={`h-3 w-3 ${isProcessing ? 'animate-spin' : ''}`} />
                  Reset Current
                </button>
                <button
                  onClick={handleResetFull}
                  disabled={isProcessing}
                  className={`flex items-center justify-center gap-1 font-black py-1.5 rounded-lg transition-all active:scale-95 uppercase tracking-widest text-[8px] border ${isDark ? 'bg-red-950/20 border-red-900/50 text-red-400 hover:bg-red-900/30' : 'bg-red-50 border-red-200 text-red-600 hover:bg-red-100'} disabled:opacity-30`}
                  title="Resets auction status to Not Started"
                >
                  <AlertOctagon className={`h-3 w-3 ${isProcessing ? 'animate-spin' : ''}`} />
                  Reset Full
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {panelView === 'BROADCAST' && (
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-1 space-y-2.5">
          {/* Themes Settings */}
          <div className={`flex flex-col gap-2 rounded-xl p-2.5 border ${isDark ? 'bg-primary/50 border-accent/10' : 'bg-gray-50 border-blue-500/10'}`}>
            <div>
              <label className={`block text-[8px] uppercase font-black tracking-[0.2em] mb-1 ${isDark ? 'text-zinc-600' : 'text-gray-400'}`}>Projector Theme</label>
              <div className={`flex flex-wrap gap-1 p-1 rounded-lg border ${isDark ? 'bg-zinc-900 border-accent/10' : 'bg-white border-blue-500/10'}`}>
                {['STANDARD', 'IPL', 'IPL_2027', 'MODERN', 'ADVAYA', 'NEON', 'FUTURISTIC'].map(l => (
                  <button
                    key={l}
                    onClick={() => updateTheme('PROJECTOR', l)}
                    className={`flex-1 min-w-[58px] px-2 py-1 rounded-md text-[7px] font-black uppercase tracking-tight transition-all ${state.projectorLayout === l
                        ? (l === 'IPL_2027' ? 'bg-gradient-to-r from-[#d6006b] to-[#005be0] text-white shadow-sm' : getPillHighlighterStyle())
                        : (isDark ? 'text-zinc-500 hover:text-white' : 'text-gray-400 hover:text-blue-600')}`}
                  >
                    {l === 'IPL_2027' ? 'IPL 2027' : l}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className={`block text-[8px] uppercase font-black tracking-[0.2em] mb-1 ${isDark ? 'text-zinc-600' : 'text-gray-400'}`}>OBS Theme</label>
              <div className={`flex flex-wrap gap-1 p-1 rounded-lg border ${isDark ? 'bg-zinc-900 border-accent/10' : 'bg-white border-blue-500/10'}`}>
                {['STANDARD', 'EMERALD_GOLD', 'IPL_2027', 'ADVAYA', 'MINIMAL', 'VERTICAL'].map(l => (
                  <button
                    key={l}
                    onClick={() => updateTheme('OBS', l)}
                    className={`flex-1 min-w-[55px] px-1.5 py-1 rounded-md text-[7px] font-black uppercase tracking-tight transition-all border
                      ${state.obsLayout === l
                        ? l === 'STANDARD'
                          ? 'bg-[#2A0A5E] border-[#00E5FF] text-white shadow-sm'
                          : l === 'EMERALD_GOLD'
                          ? 'bg-emerald-600 border-emerald-400 text-white shadow-sm'
                          : l === 'IPL_2027'
                          ? 'bg-gradient-to-r from-[#d6006b] to-[#005be0] border-[#00f0ff] text-white shadow-sm'
                          : 'bg-accent border-accent text-primary'
                        : (isDark ? 'bg-zinc-900/40 border-transparent text-zinc-500 hover:text-white' : 'bg-white border-gray-150 text-gray-400 hover:text-blue-600')}`}
                  >
                    {l === 'STANDARD' ? '💜 Purple' : l === 'EMERALD_GOLD' ? '💚 Green' : l === 'IPL_2027' ? '🏏 IPL 2027' : l.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Admin View Overrides Full Section */}
          <div className={`flex flex-col gap-2 rounded-xl p-2.5 border ${isDark ? 'bg-primary/50 border-accent/10' : 'bg-gray-50 border-blue-500/10'}`}>
            <label className={`block text-[8px] uppercase font-black tracking-[0.2em] ${isDark ? 'text-zinc-600' : 'text-gray-400'}`}>Admin View Override</label>
            <div className={`flex flex-wrap gap-1 p-1 rounded-lg border ${isDark ? 'bg-zinc-900 border-accent/10' : 'bg-white border-blue-500/10'}`}>
              {['NONE', 'SQUAD', 'PURSES', 'TOP_5', 'UNSOLD'].map(v => (
                <button
                  key={v}
                  onClick={() => {
                    if (v === 'SQUAD') {
                      setAdminView({ type: 'SQUAD', data: { teamId: teams[0]?.id } });
                    } else {
                      setAdminView(v === 'NONE' ? null : { type: v as any });
                    }
                  }}
                  className={`flex-1 px-2 py-1 rounded-md text-[7px] font-black uppercase tracking-widest transition-all ${(!state.adminViewOverride && v === 'NONE') || (state.adminViewOverride?.type === v)
                      ? getPillHighlighterStyle()
                      : (isDark ? 'text-zinc-500 hover:text-white' : 'text-gray-400 hover:text-blue-600')}`}
                >
                  {v}
                </button>
              ))}
            </div>

            {state.adminViewOverride?.type === 'SQUAD' && (
              <div className="flex flex-wrap gap-1 mt-1 p-1 rounded-lg bg-black/20">
                {teams.map(t => (
                  <button
                    key={t.id}
                    onClick={() => setAdminView({ type: 'SQUAD', data: { teamId: t.id } })}
                    className={`px-2 py-0.5 rounded text-[7px] font-black uppercase tracking-widest border transition-all ${
                      state.adminViewOverride?.data?.teamId === t.id
                      ? (isDark ? 'bg-accent text-zinc-950 border-accent' : 'bg-blue-600 text-white border-blue-600')
                      : (isDark ? 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:text-white' : 'bg-white border-gray-100 text-gray-400 hover:text-blue-600')
                    }`}
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            )}

            {/* Sponsor & Independent Screen Ticker Toggles */}
            <div className="space-y-2 pt-2 border-t border-white/5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    onClick={() => updateSponsorVisibility('PROJECTOR')}
                    className={`px-2 py-1 rounded-lg flex items-center gap-1 text-[8px] font-black uppercase tracking-widest border transition-all ${state.sponsorConfig?.showOnProjector
                        ? 'bg-accent text-primary border-accent'
                        : (isDark ? 'bg-zinc-900 border-accent/10 text-zinc-500' : 'bg-white border-blue-500/10 text-gray-400')}`}
                    title="Sponsor Logo on Projector"
                  >
                    <Monitor className="w-3 h-3" /> Proj Sponsor
                  </button>
                  <button
                    onClick={() => updateSponsorVisibility('OBS')}
                    className={`px-2 py-1 rounded-lg flex items-center gap-1 text-[8px] font-black uppercase tracking-widest border transition-all ${state.sponsorConfig?.showOnOBS
                        ? (isDark ? 'bg-purple-500 text-white border-purple-500' : 'bg-purple-600 text-white border-purple-600')
                        : (isDark ? 'bg-zinc-900 border-accent/10 text-zinc-500' : 'bg-white border-blue-500/10 text-gray-400')}`}
                    title="Sponsor Logo on OBS"
                  >
                    <Cast className="w-3 h-3" /> OBS Sponsor
                  </button>
                </div>

                <div className="relative group w-14">
                  <input
                    type="number"
                    className={`w-full border rounded-lg text-[9px] p-1 pr-5 text-center font-black tabular-nums outline-none ${isDark ? 'bg-zinc-900 border-accent/10 text-white' : 'bg-gray-50 border-blue-500/10 text-gray-900'}`}
                    value={sponsorLoop}
                    onChange={handleSponsorLoopChange}
                    onBlur={saveSponsorLoop}
                    title="Sponsor Loop Interval (Sec)"
                  />
                  <Clock className={`w-2.5 h-2.5 absolute top-1/2 -translate-y-1/2 right-1.5 ${isDark ? 'text-zinc-600' : 'text-gray-400'} pointer-events-none`} />
                </div>
              </div>

              {/* Independent Ticker Controls for Projector vs OBS */}
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[8px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Bottom Ticker:</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleScreenTicker('PROJECTOR')}
                    className={`px-2 py-1 rounded-lg flex items-center gap-1 text-[8px] font-black uppercase tracking-widest border transition-all ${projTickerActive
                        ? 'bg-orange-500 text-white border-orange-400'
                        : (isDark ? 'bg-zinc-900 border-accent/10 text-zinc-500' : 'bg-white border-blue-500/10 text-gray-400')}`}
                    title="Show or hide bottom ticker ONLY on Projector"
                  >
                    <LayoutList className="w-3 h-3" /> Proj Ticker
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleScreenTicker('OBS')}
                    className={`px-2 py-1 rounded-lg flex items-center gap-1 text-[8px] font-black uppercase tracking-widest border transition-all ${obsTickerActive
                        ? 'bg-orange-500 text-white border-orange-400'
                        : (isDark ? 'bg-zinc-900 border-accent/10 text-zinc-500' : 'bg-white border-blue-500/10 text-gray-400')}`}
                    title="Show or hide bottom ticker ONLY on OBS"
                  >
                    <LayoutList className="w-3 h-3" /> OBS Ticker
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Fullscreen Current Player Photo + Auto Mode + High-Bid Purse Table Controls */}
          <div className={`rounded-xl p-2.5 space-y-2.5 border ${isDark ? 'bg-primary/50 border-accent/10' : 'bg-gray-50 border-blue-500/10'}`}>
            {/* Fullscreen Player Photo */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[8px] font-black uppercase tracking-[0.18em] ${isDark ? 'text-cyan-400' : 'text-blue-600'}`}>
                  Fullscreen Player Photo
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={!currentPlayer}
                    onClick={() => setFullscreenPhoto('BOTH', true)}
                    className="px-2 py-0.5 rounded-md text-[7px] font-black uppercase tracking-wider bg-cyan-500 hover:bg-cyan-400 text-slate-950 border border-cyan-300 disabled:opacity-35"
                  >
                    Show Both
                  </button>
                  <button
                    type="button"
                    onClick={() => setFullscreenPhoto('BOTH', false)}
                    disabled={!state.fullscreenPhotoProjector && !state.fullscreenPhotoOBS}
                    className="px-2 py-0.5 rounded-md text-[7px] font-black uppercase tracking-wider bg-rose-600 hover:bg-rose-500 text-white border border-rose-400 disabled:opacity-35"
                  >
                    Hide Both
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div className={`flex items-center justify-between p-1.5 rounded-lg border ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200'}`}>
                  <span className={`text-[8px] font-black uppercase ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>Projector</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={!currentPlayer}
                      onClick={() => setFullscreenPhoto('PROJECTOR', true)}
                      className={`px-1.5 py-0.5 rounded text-[7px] font-black uppercase ${state.fullscreenPhotoProjector ? 'bg-emerald-500 text-zinc-950' : (isDark ? 'bg-zinc-800 text-zinc-400' : 'bg-gray-100 text-gray-600')} disabled:opacity-35`}
                    >
                      Show
                    </button>
                    <button
                      type="button"
                      onClick={() => setFullscreenPhoto('PROJECTOR', false)}
                      className={`px-1.5 py-0.5 rounded text-[7px] font-black uppercase ${!state.fullscreenPhotoProjector ? 'bg-zinc-700 text-white' : (isDark ? 'bg-zinc-800 text-zinc-400' : 'bg-gray-100 text-gray-600')}`}
                    >
                      Hide
                    </button>
                  </div>
                </div>
                <div className={`flex items-center justify-between p-1.5 rounded-lg border ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200'}`}>
                  <span className={`text-[8px] font-black uppercase ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>OBS</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={!currentPlayer}
                      onClick={() => setFullscreenPhoto('OBS', true)}
                      className={`px-1.5 py-0.5 rounded text-[7px] font-black uppercase ${state.fullscreenPhotoOBS ? 'bg-emerald-500 text-zinc-950' : (isDark ? 'bg-zinc-800 text-zinc-400' : 'bg-gray-100 text-gray-600')} disabled:opacity-35`}
                    >
                      Show
                    </button>
                    <button
                      type="button"
                      onClick={() => setFullscreenPhoto('OBS', false)}
                      className={`px-1.5 py-0.5 rounded text-[7px] font-black uppercase ${!state.fullscreenPhotoOBS ? 'bg-zinc-700 text-white' : (isDark ? 'bg-zinc-800 text-zinc-400' : 'bg-gray-100 text-gray-600')}`}
                    >
                      Hide
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Auto Mode (10s SOLD Hold -> Cycle Purses / Top 5 / Squads every 10s) */}
            <div className="pt-2 border-t border-white/5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[8px] font-black uppercase tracking-[0.18em] ${isDark ? 'text-amber-400' : 'text-amber-600'}`}>
                  Auto Idle Showcase (10s)
                </span>
                <span className="text-[7px] font-bold text-zinc-500 uppercase">Purses • Top 5 • Squads</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => toggleAutoMode('PROJECTOR')}
                  className={`py-1.5 px-2 rounded-lg text-[8px] font-black uppercase tracking-wider border flex items-center justify-center gap-1 transition-all ${
                    state.autoModeProjector
                      ? 'bg-amber-500 text-zinc-950 border-amber-400 shadow-sm'
                      : (isDark ? 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white' : 'bg-white border-gray-200 text-gray-500')
                  }`}
                >
                  <Monitor className="w-3 h-3" /> Proj Auto: {state.autoModeProjector ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => toggleAutoMode('OBS')}
                  className={`py-1.5 px-2 rounded-lg text-[8px] font-black uppercase tracking-wider border flex items-center justify-center gap-1 transition-all ${
                    state.autoModeOBS
                      ? 'bg-amber-500 text-zinc-950 border-amber-400 shadow-sm'
                      : (isDark ? 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white' : 'bg-white border-gray-200 text-gray-500')
                  }`}
                >
                  <Cast className="w-3 h-3" /> OBS Auto: {state.autoModeOBS ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            {/* High-Bid Slide-In Purse Mini-Table (OBS) */}
            <div className="pt-2 border-t border-white/5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[8px] font-black uppercase tracking-[0.18em] ${isDark ? 'text-pink-400' : 'text-pink-600'}`}>
                  OBS High-Bid Purse Table
                </span>
                <button
                  type="button"
                  onClick={() => saveHighBidPurseConfig({ highBidPurseEnabled: state.highBidPurseEnabled === false ? true : false })}
                  className={`px-2 py-0.5 rounded-md text-[7px] font-black uppercase tracking-wider border ${
                    state.highBidPurseEnabled !== false
                      ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                      : (isDark ? 'bg-zinc-900 border-zinc-800 text-zinc-500' : 'bg-white border-gray-200 text-gray-500')
                  }`}
                >
                  {state.highBidPurseEnabled !== false ? 'Enabled' : 'Disabled'}
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <label className="block text-[7px] font-bold uppercase text-zinc-500 mb-0.5">Open &gt; ₹</label>
                  <input
                    type="number"
                    value={highBidThresholdInput}
                    onChange={(e) => setHighBidThresholdInput(e.target.value)}
                    onBlur={() => saveHighBidPurseConfig()}
                    className={`w-full border rounded-lg text-[9px] py-1 px-2 font-black tabular-nums outline-none ${isDark ? 'bg-zinc-900 border-zinc-800 text-white' : 'bg-white border-gray-200 text-gray-900'}`}
                    title="Bid threshold above which mini purse table slides in"
                  />
                </div>
                <div>
                  <label className="block text-[7px] font-bold uppercase text-zinc-500 mb-0.5">Close Sec</label>
                  <input
                    type="number"
                    min={2}
                    max={30}
                    value={highBidCloseSecInput}
                    onChange={(e) => setHighBidCloseSecInput(e.target.value)}
                    onBlur={() => saveHighBidPurseConfig()}
                    className={`w-full border rounded-lg text-[9px] py-1 px-2 font-black tabular-nums outline-none ${isDark ? 'bg-zinc-900 border-zinc-800 text-white' : 'bg-white border-gray-200 text-gray-900'}`}
                    title="Auto-close mini table after N seconds"
                  />
                </div>
                <div>
                  <label className="block text-[7px] font-bold uppercase text-zinc-500 mb-0.5">Close ≥ ₹ (0=Off)</label>
                  <input
                    type="number"
                    min={0}
                    value={highBidCloseAmountInput}
                    onChange={(e) => setHighBidCloseAmountInput(e.target.value)}
                    onBlur={() => saveHighBidPurseConfig()}
                    className={`w-full border rounded-lg text-[9px] py-1 px-2 font-black tabular-nums outline-none ${isDark ? 'bg-zinc-900 border-zinc-800 text-white' : 'bg-white border-gray-200 text-gray-900'}`}
                    title="Optional upper bid amount where mini table closes immediately"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Player Numbers Visibility Toggle */}
          <div className={`rounded-xl p-2.5 flex items-center justify-between gap-2 border ${isDark ? 'bg-primary/40 border-accent/10' : 'bg-gray-50 border-blue-500/10'}`}>
            <div className="flex items-center gap-1.5 min-w-0">
              {(state.hidePlayerNumbers || state.draftBoardState?.hidePlayerNumbers) ? (
                <EyeOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              )}
              <div className="min-w-0">
                <p className={`text-[9px] font-black uppercase tracking-widest truncate ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>
                  Player Numbers
                </p>
                <p className="text-[7px] font-bold text-zinc-500 uppercase truncate">
                  {(state.hidePlayerNumbers || state.draftBoardState?.hidePlayerNumbers) ? 'Hidden on all displays' : 'Shown across displays'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                if (!activeAuctionId) return;
                const nextHide = !(state.hidePlayerNumbers || state.draftBoardState?.hidePlayerNumbers);
                try {
                  await safeUpdateAuctionDoc(activeAuctionId, {
                    hidePlayerNumbers: nextHide,
                    'draftBoardState.hidePlayerNumbers': nextHide
                  }, db);
                  showNotification(nextHide ? 'Player numbers hidden everywhere.' : 'Player numbers visible everywhere.', 'success');
                } catch (e: any) {
                  showNotification(e?.message || 'Failed to update player numbers setting.');
                }
              }}
              className={`px-2.5 py-1 rounded-lg text-[8px] font-black uppercase tracking-wider flex items-center gap-1 border transition-all shrink-0 ${
                (state.hidePlayerNumbers || state.draftBoardState?.hidePlayerNumbers)
                  ? 'bg-amber-500 text-black border-amber-400'
                  : 'bg-emerald-600 text-white border-emerald-500'
              }`}
            >
              {(state.hidePlayerNumbers || state.draftBoardState?.hidePlayerNumbers) ? <><EyeOff className="w-3 h-3" /> Hidden</> : <><Eye className="w-3 h-3" /> Visible</>}
            </button>
          </div>

          {/* Curator Portal Access & Password */}
          <div className={`rounded-xl p-2.5 space-y-2 border ${isDark ? 'bg-primary/40 border-accent/10' : 'bg-gray-50 border-blue-500/10'}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Shield className={`w-3.5 h-3.5 ${isDark ? 'text-amber-400' : 'text-blue-600'}`} />
                <span className={`text-[9px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>Curator Portal Access</span>
              </div>
              <span className={`px-1.5 py-0.5 rounded text-[7px] font-black uppercase tracking-wider ${
                state.curatorPassword ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-zinc-800 text-zinc-400'
              }`}>
                {state.curatorPassword ? 'Locked' : 'Open'}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <input
                  type={showCuratorPass ? 'text' : 'password'}
                  value={curatorPassInput}
                  onChange={(e) => setCuratorPassInput(e.target.value)}
                  placeholder="Set curator password..."
                  className={`w-full border rounded-lg text-[10px] py-1.5 pl-2.5 pr-7 font-bold outline-none ${isDark ? 'bg-zinc-900 border-accent/15 text-white' : 'bg-white border-blue-500/15 text-gray-900'}`}
                />
                <button
                  type="button"
                  onClick={() => setShowCuratorPass(!showCuratorPass)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-white"
                  title={showCuratorPass ? 'Hide password' : 'Show password'}
                >
                  {showCuratorPass ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                </button>
              </div>
              <button
                type="button"
                disabled={savingCuratorPass}
                onClick={() => handleSaveCuratorPass(curatorPassInput)}
                className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-black text-[8px] uppercase tracking-wider shrink-0"
              >
                {savingCuratorPass ? '...' : 'Save'}
              </button>
              {state.curatorPassword && (
                <button
                  type="button"
                  disabled={savingCuratorPass}
                  onClick={() => handleSaveCuratorPass('')}
                  className="p-1.5 rounded-lg bg-red-500/15 hover:bg-red-600 text-red-400 hover:text-white border border-red-500/30 shrink-0"
                  title="Remove Curator Password"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(getCuratorUrl());
                  showNotification('Curator Portal link copied!', 'success');
                }}
                className={`py-1.5 rounded-lg text-[8px] font-black uppercase tracking-wider flex items-center justify-center gap-1 border ${isDark ? 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white' : 'bg-white border-gray-200 text-gray-600'}`}
              >
                <Copy className="w-3 h-3" /> Copy Curator
              </button>
              <button
                type="button"
                onClick={() => window.open(getCuratorUrl(), '_blank')}
                className={`py-1.5 rounded-lg text-[8px] font-black uppercase tracking-wider flex items-center justify-center gap-1 border ${isDark ? 'bg-zinc-900 border-zinc-800 text-emerald-400 hover:bg-emerald-500/10' : 'bg-white border-gray-200 text-emerald-600'}`}
              >
                <ExternalLink className="w-3 h-3" /> Open Curator
              </button>
            </div>
          </div>

          {/* Size Repair */}
          <div className={`rounded-xl p-2.5 flex justify-between items-center border ${isDark ? 'bg-primary/40 border-accent/10' : 'bg-gray-50 border-blue-500/10'}`}>
            <div className="flex items-center gap-2 ml-1">
              <ShieldAlert className={`w-3.5 h-3.5 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`} />
              <div>
                <p className={`text-[9px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Size Repair</p>
                <p className="text-[7px] font-bold text-zinc-500 uppercase">Database Cleanup</p>
              </div>
            </div>
            <button
              onClick={async () => {
                if (window.confirm("This will overwrite your auction document with a clean version, removing large bulky data that exceeds 1MB limits. Your sub-collections are safe. Continue?")) {
                  try {
                    setIsProcessing(true);
                    await repairAuctionDocument();
                    showNotification("Repair successful! Document size reset.", "success");
                  } catch (e: any) {
                    showNotification("Repair failed: " + e.message);
                  } finally {
                    setIsProcessing(false);
                  }
                }
              }}
              className={`px-3 py-1.5 rounded-lg text-[8px] font-black uppercase tracking-widest transition-all ${isDark ? 'bg-zinc-800 text-zinc-400 hover:text-red-400' : 'bg-white border-gray-100 text-gray-400 hover:text-red-500'} border`}
            >
              {isProcessing ? <Loader2 className="w-3 h-3 animate-spin"/> : 'Run Repair'}
            </button>
          </div>
        </div>
      )}

      {panelView === 'TEAMS' && (
        <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
          {teams.map((team: Team) => (
            <TeamStatusCard key={team.id} team={team} />
          ))}
        </div>
      )}

      <SpinningWheelModal isOpen={showWheelModal} onClose={() => setShowWheelModal(false)} />
    </div>
  );
};

export default LiveAdminPanel;