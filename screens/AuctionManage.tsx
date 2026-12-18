import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { db } from '../firebase';
import { AuctionSetup, Team, Player, AuctionCategory, Sponsor, PlayerRole, RegistrationConfig, FormField, RegisteredPlayer, BidIncrementSlab, CaptainCode, RegistrationCode, UserRole } from '../types';
import { getEffectiveBasePrice, compressImage, uploadImageOrFallback, uploadBase64FieldsToStorage, ensurePayloadWithinLimit, safeSaveAuctionDocument, safeUpdateAuctionDoc, compactMediaRef, getUtf8ByteSize, FORBIDDEN_BLOATED_AUCTION_FIELDS, pruneAndRepairAuctionDocument, resolveTeamSquad, compactTeamPlayerEntry, compactTeamPlayersList, safeBuildTeamUpdatePayload, findPlayerRegistration, getPlayerFieldValue } from '../utils';
import { 
    ArrowLeft, Plus, Trash2, Edit, Save, X, Upload, Users, Layers, Trophy, 
    DollarSign, Image as ImageIcon, Briefcase, FileText, Settings, QrCode, 
    AlignLeft, CheckSquare, Square, Palette, ChevronDown, Search, CheckCircle, 
    XCircle, Clock, Calendar, Info, ListPlus, Eye, EyeOff, Copy, Link as LinkIcon, 
    Check as CheckIcon, Check, ShieldCheck, Tag, User, TrendingUp, CreditCard, Shield, 
    UserCheck, UserX, Share2, Download, FileSpreadsheet, Filter, Key, 
    ExternalLink, LayoutList, ToggleRight, ToggleLeft, RefreshCw, FileUp, 
    Star, UserPlus, Loader2, FileDown, ChevronRight, Zap, ListChecks, Type, Hash, ChevronDownCircle, Megaphone, Phone, Printer, LayoutGrid, Maximize2, AlertTriangle, Move, Sparkles, Crown, Camera
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import firebase from 'firebase/compat/app';
import 'firebase/compat/firestore';
import * as XLSX from 'xlsx';
import { jsPDF } from "jspdf";
import html2canvas from "html2canvas";
import { useAuction } from '../hooks/useAuction';

import heic2any from 'heic2any';
import { useTheme } from '../contexts/ThemeContext';
import { InPlaceDropdown } from '../components/InPlaceDropdown';

import RecollectionManager from './RecollectionManager';
import TeamPosterModal from '../components/TeamPosterModal';
import TeamPdfExportModal from '../components/TeamPdfExportModal';
import TeamPhotoPdfExportModal from '../components/TeamPhotoPdfExportModal';
import AuctionAwardsModal from '../components/AuctionAwardsModal';
import { RegistrationExportHub } from '../components/RegistrationExportHub';
import { SummaryExportHub } from '../components/SummaryExportHub';
import { downloadStyledRegistrationExcel, downloadMultiSheetStyledExcel, StyledExcelColumn, StyledExcelSheetSpec } from '../utils/styledExcelExport';
import { RegistrationPopupsEditor } from '../components/RegistrationPopupsEditor';
import { MediaImage, resolveMediaSrc, preloadImagesForPdf, getPdfFittedImageStyle } from '../components/MediaImage';

const DEFAULT_REG_CONFIG: RegistrationConfig = {
    isEnabled: false,
    registrationStatus: 'OPEN',
    autoApprove: false,
    includePayment: false,
    paymentMethod: 'MANUAL',
    isPublic: true,
    hideLandingPage: false,
    fee: 0,
    upiId: '',
    upiName: '',
    qrCodeUrl: '',
    terms: '1. Registration fee is non-refundable.\n2. Players must reporting 30 mins before match.',
    welcomePopup: { isEnabled: false, message: '', autoCloseTimer: 0 },
    welcomePosterUrl: '',
    maxRegistrations: 36,
    hideProgressBar: false,
    reserveSlotsEnabled: false,
    reserveSlotsCount: 0,
    customFields: [],
    organizerContacts: [],
    basicFields: {
        name: { show: true, required: true },
        dob: { show: true, required: true },
        photo: { show: true, required: true },
        mobile: { show: true, required: true },
        gender: { show: true, required: true },
        role: { show: true, required: true }
    },
    enableCaptainCodes: true,
    enablePlayerCodes: true,
    jerseyDetailsEnabled: false,
    jerseyFields: {
        name: { show: true, required: true },
        number: { show: true, required: true },
        size: { show: true, required: true, options: ['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'] }
    }
};

const TabLoader: React.FC<{ message: string; isDark: boolean }> = ({ message, isDark }) => (
    <div className={`flex flex-col items-center justify-center py-20 px-6 rounded-[2.5rem] border ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-100 shadow-sm'} animate-pulse`}>
        <div className="flex flex-col items-center gap-4">
            <Loader2 className={`w-10 h-10 animate-spin ${isDark ? 'text-accent' : 'text-blue-600'}`} />
            <p className={`text-[10px] font-black uppercase tracking-[0.2em] text-center ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                {message}
            </p>
        </div>
    </div>
);

const AuctionManage: React.FC = () => {
    const { theme } = useTheme();
    const isDark = theme === 'dark';
    const { userProfile } = useAuction();
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const [activeTab, setActiveTab] = useState<'SETTINGS' | 'TEAMS' | 'PLAYERS' | 'REQUESTS' | 'CATEGORIES' | 'ROLES' | 'SPONSORS' | 'REGISTRATION' | 'WAITLIST' | 'CAPTAIN_CODES' | 'REG_CODES' | 'RECOLLECTION' | 'EXPORT'>('SETTINGS');
    const [loading, setLoading] = useState(true);
    const [auction, setAuction] = useState<AuctionSetup | null>(null);

    const [teams, setTeams] = useState<Team[]>([]);
    const [players, setPlayers] = useState<Player[]>([]);
    const [categories, setCategories] = useState<AuctionCategory[]>([]);
    const [roles, setRoles] = useState<PlayerRole[]>([]);
    const [sponsors, setSponsors] = useState<Sponsor[]>([]);
    const [registrations, setRegistrations] = useState<RegisteredPlayer[]>([]);
    const [waitlist, setWaitlist] = useState<any[]>([]);
    const [captainCodes, setCaptainCodes] = useState<CaptainCode[]>([]);
    const [registrationCodes, setRegistrationCodes] = useState<RegistrationCode[]>([]);
    
    const [teamsLoaded, setTeamsLoaded] = useState(false);
    const [playersLoaded, setPlayersLoaded] = useState(false);
    const [categoriesLoaded, setCategoriesLoaded] = useState(false);
    const [rolesLoaded, setRolesLoaded] = useState(false);
    const [sponsorsLoaded, setSponsorsLoaded] = useState(false);
    const [registrationsLoaded, setRegistrationsLoaded] = useState(false);
    const [waitlistLoaded, setWaitlistLoaded] = useState(false);
    const [captainCodesLoaded, setCaptainCodesLoaded] = useState(false);
    const [registrationCodesLoaded, setRegistrationCodesLoaded] = useState(false);
    
    const [showRegCodeModal, setShowRegCodeModal] = useState(false);
    const [editRegCode, setEditRegCode] = useState<any>({ code: '', assignedTo: 'General Code', usageLimit: 1, isActive: true });
    
    const [regConfig, setRegConfig] = useState<RegistrationConfig>(DEFAULT_REG_CONFIG);

    const [settingsForm, setSettingsForm] = useState({
        title: '', fullTournamentName: '', season: '', date: '', matchesDate: '', sport: '', purseValue: 0, basePrice: 0, bidIncrement: 0, playersPerTeam: 0, totalTeams: 0, logoUrl: '', dateTBD: false, venue: '', eventVenue: '',
        unlimitedPurse: false, autoReserveFunds: false, auctionType: 'BIDDING' as 'BIDDING' | 'DRAFT_BOARD'
    });
    const [slabs, setSlabs] = useState<BidIncrementSlab[]>([]);
    const [newSlab, setNewSlab] = useState({ from: '', increment: '' });

    // CRUD Modals
    const [showModal, setShowModal] = useState(false);
    const [modalType, setModalType] = useState<'TEAM' | 'PLAYER' | 'CATEGORY' | 'ROLE' | 'SPONSOR' | 'CSV'>('TEAM');
    const [editItem, setEditItem] = useState<any>(null);
    const [previewImage, setPreviewImage] = useState('');
    const fileInputRef = useRef<HTMLInputElement>(null);
    const logoInputRef = useRef<HTMLInputElement>(null);
    const qrInputRef = useRef<HTMLInputElement>(null);
    const regLogoInputRef = useRef<HTMLInputElement>(null);
    const regBannerInputRef = useRef<HTMLInputElement>(null);
    const welcomePosterInputRef = useRef<HTMLInputElement>(null);

    // Custom Field State
    const [newField, setNewField] = useState<Partial<FormField>>({ label: '', type: 'text', required: true, options: [] });
    const [optionInput, setOptionInput] = useState('');

    // Registration Details Modal
    const [showRegModal, setShowRegModal] = useState(false);
    const [selectedReg, setSelectedReg] = useState<RegisteredPlayer | null>(null);
    const [isEditingReg, setIsEditingReg] = useState(false);
    const [expandedRegId, setExpandedRegId] = useState<string | null>(null);
    const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
    const [regSearchQuery, setRegSearchQuery] = useState('');
    const [regStatusFilter, setRegStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
    const [selectedRegIds, setSelectedRegIds] = useState<string[]>([]);
    const [allAuctions, setAllAuctions] = useState<any[]>([]);
    const [confirmAction, setConfirmAction] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);
    const [notification, setNotification] = useState<{ message: string; type: 'error' | 'success' } | null>(null);
    const [copySuccess, setCopySuccess] = useState(false);
    const [isAuctionSelectorOpen, setIsAuctionSelectorOpen] = useState(false);
    const [isTabSelectorOpen, setIsTabSelectorOpen] = useState(false);
    const [showRazorpaySecret, setShowRazorpaySecret] = useState(false);
    const [showWebhookSecret, setShowWebhookSecret] = useState(false);
    const [reconcilingId, setReconcilingId] = useState<string | null>(null);
    const [isBulkReconciling, setIsBulkReconciling] = useState(false);
    const [isApprovingAllPaid, setIsApprovingAllPaid] = useState(false);
    const [webhookCopied, setWebhookCopied] = useState(false);
    const [regLinkSearch, setRegLinkSearch] = useState('');
    const [isSyncingPlayers, setIsSyncingPlayers] = useState(false);
    const autoSyncedPlayerKeysRef = useRef<Set<string>>(new Set());
    const lastAutoReconcileKeyRef = useRef<string>('');
    const autoApprovingIdsRef = useRef<Set<string>>(new Set());

    const normalizePhone10 = (val?: string | number | null) => {
        const digits = String(val || '').replace(/\D/g, '');
        return digits.length >= 10 ? digits.slice(-10) : digits;
    };

    const handleReconcilePayment = async (regId: string, orderId?: string, paymentId?: string) => {
        if (!id) return;
        setReconcilingId(regId);
        try {
            const res = await fetch('/api/reconcile-payment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    auctionId: id,
                    registrationId: regId,
                    razorpayOrderId: orderId,
                    razorpayPaymentId: paymentId
                })
            });

            const contentType = res.headers.get('content-type') || '';
            let data: any = null;
            if (contentType.includes('application/json')) {
                data = await res.json();
            } else {
                throw new Error("Reconciliation service returned a non-JSON response.");
            }

            if (data.reconciled) {
                // Apply update via client-side Firestore SDK with authenticated organizer credentials
                try {
                    const targetReg = registrations.find(r => r.id === regId);
                    const fee = data.amount || targetReg?.finalFeePaid || targetReg?.amountExpected || regConfig.fee || 0;
                    await db.collection('auctions').doc(id).collection('registrations').doc(regId).update({
                        paymentStatus: 'PAID',
                        isDraft: false,
                        status: 'APPROVED',
                        razorpayPaymentId: data.paymentId || paymentId || '',
                        razorpayOrderId: data.orderId || orderId || '',
                        amountPaid: fee,
                        finalFeePaid: fee,
                        paymentMethod: data.method || 'RAZORPAY',
                        paymentVerifiedAt: Date.now(),
                        paymentVerifiedVia: 'ADMIN_RECONCILE',
                        lastPaymentError: ''
                    });
                    if (targetReg) {
                        await handleApproveAndAdd({
                            ...targetReg,
                            paymentStatus: 'PAID',
                            isDraft: false,
                            status: 'APPROVED',
                            razorpayPaymentId: data.paymentId || paymentId || ''
                        });
                    }
                } catch (clientSyncErr: any) {
                    console.warn("Client sync note:", clientSyncErr.message);
                }
                showNotification(`Payment verified on Razorpay (${data.paymentId || 'Captured'})! Status updated to Payment Received and approved to pool.`, "success");
            } else {
                showNotification(data.message || "No captured payment found on Razorpay for this order.", "error");
            }
        } catch (err: any) {
            console.warn("Reconciliation error:", err.message);
            const targetReg = registrations.find(r => r.id === regId);
            setConfirmAction({
                title: "Mark as Paid & Approve Manually?",
                message: `Server check reported: ${err.message}. If you have received this player's fee in your Razorpay/bank account, click Confirm to immediately mark their status as Payment Received and add them to the Player Pool.`,
                onConfirm: async () => {
                    try {
                        const fee = targetReg?.finalFeePaid || targetReg?.amountExpected || regConfig.fee || 0;
                        await db.collection('auctions').doc(id).collection('registrations').doc(regId).update({
                            paymentStatus: 'PAID',
                            isDraft: false,
                            status: 'APPROVED',
                            amountPaid: fee,
                            finalFeePaid: fee,
                            paymentVerifiedAt: Date.now(),
                            paymentVerifiedVia: 'ADMIN_MANUAL',
                            verifiedManuallyByAdmin: true,
                            lastPaymentError: ''
                        });
                        if (targetReg) {
                            await handleApproveAndAdd({ ...targetReg, paymentStatus: 'PAID', isDraft: false, status: 'APPROVED' });
                        }
                        showNotification("Player successfully marked as Payment Received and approved to Player Pool!", "success");
                    } catch (e: any) {
                        showNotification("Manual update failed: " + e.message, "error");
                    }
                    setConfirmAction(null);
                }
            });
            showNotification(err.message, "error");
        } finally {
            setReconcilingId(null);
        }
    };

    const handleBulkReconcile = async () => {
        if (!id) return;
        setIsBulkReconciling(true);
        try {
            const res = await fetch('/api/reconcile-payment', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ auctionId: id })
            });
            const contentType = res.headers.get('content-type') || '';
            let data: any = null;
            if (contentType.includes('application/json')) {
                data = await res.json();
            } else {
                throw new Error("Bulk reconciliation endpoint returned a non-JSON response.");
            }

            if (data.reconciledCount > 0 && Array.isArray(data.reconciledItems)) {
                // Finalize client-side Firestore documents for reconciled players
                for (const item of data.reconciledItems) {
                    try {
                        await db.collection('auctions').doc(id).collection('registrations').doc(item.registrationId).update({
                            paymentStatus: 'PAID',
                            isDraft: false,
                            status: 'APPROVED',
                            razorpayPaymentId: item.paymentId,
                            razorpayOrderId: item.orderId,
                            amountPaid: item.amount,
                            finalFeePaid: item.amount,
                            paymentMethod: item.method || 'RAZORPAY',
                            paymentVerifiedAt: Date.now(),
                            paymentVerifiedVia: 'ADMIN_RECONCILE',
                            lastPaymentError: ''
                        });
                        const regObj = registrations.find(r => r.id === item.registrationId);
                        if (regObj) {
                            await handleApproveAndAdd({ ...regObj, paymentStatus: 'PAID', isDraft: false, status: 'APPROVED' });
                        }
                    } catch (syncErr: any) {
                        console.warn("Bulk client sync note:", syncErr.message);
                    }
                }
                showNotification(`Successfully reconciled ${data.reconciledCount} of ${data.totalChecked} pending payments!`, "success");
            } else {
                showNotification(`Checked ${data.totalChecked || 0} pending payments. All are up to date.`, "success");
            }
        } catch (err: any) {
            showNotification(`Bulk reconciliation error: ${err.message}`, "error");
        } finally {
            setIsBulkReconciling(false);
        }
    };

    useEffect(() => {
        if (!id || !registrationsLoaded || activeTab !== 'REQUESTS') return;
        const unpaidDraftRegs = registrations.filter(
            (r) =>
                r.paymentStatus !== 'PAID' &&
                r.paymentStatus !== 'COMPLETED' &&
                r.paymentStatus !== 'FREE' &&
                r.paymentStatus !== 'ADMIN_EXEMPT' &&
                (r.paymentStatus === 'PENDING_PAYMENT' || r.paymentStatus === 'FAILED' || r.isDraft)
        );
        if (unpaidDraftRegs.length === 0) return;

        const key = `${id}:${unpaidDraftRegs.map((r) => r.id).sort().join(',')}`;
        if (lastAutoReconcileKeyRef.current === key) return;
        lastAutoReconcileKeyRef.current = key;

        let cancelled = false;
        (async () => {
            try {
                const res = await fetch('/api/reconcile-payment', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ auctionId: id })
                });
                if (!res.ok || !(res.headers.get('content-type') || '').includes('application/json')) return;
                const data = await res.json();
                if (cancelled || !data?.reconciledCount || !Array.isArray(data.reconciledItems)) return;

                let syncedCount = 0;
                for (const item of data.reconciledItems) {
                    if (cancelled) break;
                    try {
                        const shouldApprove = Boolean(regConfig?.autoApprove);
                        await db.collection('auctions').doc(id).collection('registrations').doc(item.registrationId).update({
                            paymentStatus: 'PAID',
                            isDraft: false,
                            ...(shouldApprove ? { status: 'APPROVED' } : {}),
                            razorpayPaymentId: item.paymentId,
                            razorpayOrderId: item.orderId,
                            amountPaid: item.amount,
                            finalFeePaid: item.amount,
                            paymentMethod: item.method || 'RAZORPAY',
                            paymentVerifiedAt: Date.now(),
                            paymentVerifiedVia: 'AUTO_RECONCILE',
                            lastPaymentError: ''
                        });
                        if (shouldApprove) {
                            const regObj = registrations.find((r) => r.id === item.registrationId);
                            if (regObj) {
                                await handleApproveAndAdd({ ...regObj, paymentStatus: 'PAID', isDraft: false, status: 'APPROVED' });
                            }
                        }
                        syncedCount += 1;
                    } catch (syncErr: any) {
                        console.warn('Auto reconcile sync note:', syncErr?.message);
                    }
                }
                if (syncedCount > 0 && !cancelled) {
                    showNotification(`Detected ${syncedCount} completed Razorpay payment(s) and updated to Payment Received!`, 'success');
                }
            } catch {
                // Silent background check; manual Reconcile remains available
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [id, registrationsLoaded, activeTab, registrations, regConfig?.autoApprove]);

    const copyWebhookUrl = () => {
        const url = 'https://www.smsportslive.in/api/razorpay-webhook';
        navigator.clipboard.writeText(url);
        setWebhookCopied(true);
        setTimeout(() => setWebhookCopied(false), 3000);
    };

    const showNotification = (message: string, type: 'error' | 'success' = 'error') => {
        setNotification({ message, type });
        setTimeout(() => setNotification(null), 5000);
    };

    useEffect(() => {
        if (!userProfile?.uid) return;
        const unsub = db.collection('auctions')
            .where('createdBy', '==', userProfile.uid)
            .onSnapshot(snap => {
                const data = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                setAllAuctions(data);
            });
        return () => unsub();
    }, [userProfile]);
    
    // PDF Export States
    const [pdfTheme, setPdfTheme] = useState<'NORMAL' | 'ADVAYA'>('NORMAL');
    const [selectedFields, setSelectedFields] = useState<string[]>(['playerNumber', 'name', 'fullName', 'profilePic', 'mobile', 'category', 'role', 'soldPrice', 'soldTo', 'jerseyName', 'jerseyNumber', 'jerseySize']);
    const [viewSummary, setViewSummary] = useState(false);
    const [showPosterModal, setShowPosterModal] = useState(false);
    const [showPdfModal, setShowPdfModal] = useState(false);
    const [showPhotoPdfModal, setShowPhotoPdfModal] = useState(false);
    const [showAwardsModal, setShowAwardsModal] = useState(false);
    const [captainSearchQuery, setCaptainSearchQuery] = useState('');
    const [modalTeamId, setModalTeamId] = useState<string | number | undefined>(undefined);
    const [playersPerPage, setPlayersPerPage] = useState<1 | 2 | 4 | 6 | 9 | 'LIST'>(1);
    const [exportCategorizedPDF, setExportCategorizedPDF] = useState(false);
    const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);
    const isPdfCancelled = useRef(false);
    const [pdfProgress, setPdfProgress] = useState(0);
    const [autoAssignFromBoard, setAutoAssignFromBoard] = useState(false);
    const [systemBranding, setSystemBranding] = useState({ logo: '', tagline: 'Your streaming partner' });

    const filteredRegistrations = registrations.filter(reg => {
        const nameLower = String(reg.fullName || '').toLowerCase();
        const mobileStr = String(reg.mobile || '');
        const queryLower = regSearchQuery.toLowerCase();
        const matchesSearch = !queryLower || nameLower.includes(queryLower) || mobileStr.includes(regSearchQuery);
        const matchesStatus = regStatusFilter === 'ALL' || reg.status === regStatusFilter;
        return matchesSearch && matchesStatus;
    });

    const toggleSelectReg = (regId: string) => {
        setSelectedRegIds(prev =>
            prev.includes(regId) ? prev.filter(id => id !== regId) : [...prev, regId]
        );
    };

    const handleSelectAllVisibleRegs = () => {
        const visibleIds = filteredRegistrations.map(r => String(r.id));
        const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(rid => selectedRegIds.includes(rid));
        if (allVisibleSelected) {
            setSelectedRegIds(prev => prev.filter(rid => !visibleIds.includes(rid)));
        } else {
            setSelectedRegIds(prev => Array.from(new Set([...prev, ...visibleIds])));
        }
    };

    const handleClearRegSelection = () => {
        setSelectedRegIds([]);
    };

    const autoAssignPlayerNumbers = async () => {
        if (!auction?.id) return;
        setIsGeneratingPDF(true);
        try {
            if (autoAssignFromBoard) {
                // Fetch All Category Board Data
                const draftsSnap = await db.collection('auctions').doc(id!).collection('arrangementDrafts').get();
                const settingsDoc = draftsSnap.docs.find(d => d.id === 'SETTINGS');
                const settings = settingsDoc?.data() || {};
                
                const colCount = (6 + (settings.colCountExtra || 0));
                const continuousNumbering = settings.continuousNumbering !== false; // Default to true if not specified, or match the arrangement logic

                const boardMap: { [playerId: string]: number } = {};
                
                // Get Categories for order mapping
                const catsSnap = await db.collection('auctions').doc(id!).collection('categories').get();
                const sortedCats = catsSnap.docs.map(d => ({ id: d.id, ...d.data() } as any))
                    .sort((a, b) => (a.order || 0) - (b.order || 0));

                draftsSnap.docs.forEach(doc => {
                    if (doc.id === 'SETTINGS') return;
                    const data = doc.data();
                    const slots = data.slots || {};
                    const catIndex = sortedCats.findIndex(c => c.id === doc.id);
                    
                    Object.entries(slots).forEach(([slotKey, slotData]: [string, any]) => {
                        if (slotData.playerId) {
                            // Extract r, c from slotKey (format: CATR_C)
                            const match = slotKey.match(/(\d+)_(\d+)$/);
                            if (match) {
                                const rowIdx = parseInt(match[1]) - 1;
                                const colIdx = parseInt(match[2]) - 1;
                                
                                let slotNumber = 0;
                                if (catIndex !== -1) {
                                    slotNumber = (catIndex * colCount) + (rowIdx * colCount) + colIdx + 1;
                                } else {
                                    slotNumber = (rowIdx * colCount) + colIdx + 1;
                                }
                                boardMap[String(slotData.playerId)] = slotNumber;
                            }
                        }
                    });
                });

                if (Object.keys(boardMap).length === 0) {
                    showNotification("No placements found on Category Board to assign from.");
                    setIsGeneratingPDF(false);
                    return;
                }

                const batch = db.batch();
                let assignCount = 0;
                registrations.forEach(reg => {
                    if (boardMap[reg.id]) {
                        batch.update(db.collection('auctions').doc(id!).collection('registrations').doc(reg.id), {
                            playerNumber: boardMap[reg.id]
                        });
                        assignCount++;
                    }
                });
                await batch.commit();
                showNotification(`Assigned ${assignCount} player numbers from Category Board!`, "success");
            } else {
                const sortedRegs = [...registrations].sort((a, b) => (a.submittedAt || 0) - (b.submittedAt || 0));
                const batch = db.batch();
                sortedRegs.forEach((reg, index) => {
                    const docRef = db.collection('auctions').doc(id!).collection('registrations').doc(reg.id);
                    batch.update(docRef, { playerNumber: index + 1 });
                });
                await batch.commit();
                showNotification("Player numbers assigned by registration order!", "success");
            }
        } catch (e: any) {
            showNotification("Error assigning numbers: " + e.message);
        }
        setIsGeneratingPDF(false);
    };

    const handleUpdatePlayerNumber = async (regId: string, value: string) => {
        const num = parseInt(value);
        if (isNaN(num)) return;
        try {
            await db.collection('auctions').doc(id!).collection('registrations').doc(regId).update({
                playerNumber: num
            });
            showNotification("Number updated", "success");
        } catch (e: any) {
            showNotification("Update failed: " + e.message);
        }
    };

    const handleExportExcel = async (_mode: 'MASTER') => {
        if (!id) return;

        const columns: StyledExcelColumn[] = [];
        const addCol = (colId: string, header: string, align: 'left' | 'center' | 'right' = 'left', minWidth = 14) => {
            if (selectedFields.includes(colId)) columns.push({ key: colId, header, align, minWidth });
        };

        addCol('playerNumber', 'Player #', 'center', 11);
        addCol('name', 'Player Name', 'left', 22);
        addCol('fullName', 'Player Name', 'left', 22);
        addCol('category', 'Category', 'center', 14);
        addCol('role', 'Role', 'left', 16);
        addCol('playerType', 'Role', 'left', 16);
        addCol('soldPrice', 'Sold Price', 'right', 13);
        addCol('soldTo', 'Team', 'left', 18);
        addCol('isTraded', 'Traded', 'center', 10);
        addCol('mobile', 'Mobile', 'center', 15);
        addCol('jerseyName', 'Jersey Name', 'left', 18);
        addCol('jerseyNumber', 'Jersey No.', 'center', 12);
        addCol('jerseySize', 'Jersey Size', 'center', 12);
        (regConfig.customFields || []).forEach(cf => addCol(`cf_${cf.id}`, cf.label, 'left', 16));

        const uniqueColumns: StyledExcelColumn[] = [];
        const seenHeaders = new Set<string>();
        columns.forEach(c => {
            if (!seenHeaders.has(c.header)) {
                seenHeaders.add(c.header);
                uniqueColumns.push(c);
            }
        });
        if (uniqueColumns.length === 0) {
            uniqueColumns.push(
                { key: 'name', header: 'Player Name', align: 'left', minWidth: 22 },
                { key: 'soldTo', header: 'Team', align: 'left', minWidth: 18 },
                { key: 'soldPrice', header: 'Sold Price', align: 'right', minWidth: 13 }
            );
        }

        const teamSheets: StyledExcelSheetSpec[] = [];
        const masterRows: Record<string, any>[] = [];
        const seenSoldIds = new Set<string>();

        teams.forEach(team => {
            const teamPlayers = resolveTeamSquad(team, players);
            const ownerName = team.ownerName || team.owner || '';
            const isOwnerCaptain = team.isOwnerCaptain !== false && !team.captainName && !!ownerName;
            const captainName = team.captainName || (isOwnerCaptain ? ownerName : '');
            const ownerInPlayers = teamPlayers.find(p => p.name.trim().toLowerCase() === ownerName.trim().toLowerCase());

            const sheetRows: Record<string, any>[] = [];

            if (isOwnerCaptain && !ownerInPlayers && ownerName) {
                const ownerReg = findPlayerRegistration({ name: ownerName, mobile: team.ownerPhone }, registrations);
                const ownerRow: Record<string, any> = {
                    playerNumber: ownerReg?.playerNumber || '-',
                    name: `${ownerName} (C)`,
                    fullName: `${ownerName} (C)`,
                    category: 'Franchise Owner',
                    role: 'Captain & Owner',
                    playerType: 'Captain & Owner',
                    soldPrice: 'Retained',
                    soldTo: team.name,
                    isTraded: 'NO',
                    mobile: team.ownerPhone || ownerReg?.mobile || '-',
                    jerseyName: (ownerReg as any)?.jerseyName || ownerName,
                    jerseyNumber: (ownerReg as any)?.jerseyNumber ?? '-',
                    jerseySize: (ownerReg as any)?.jerseySize || '-'
                };
                (regConfig.customFields || []).forEach(cf => {
                    ownerRow[`cf_${cf.id}`] = ownerReg ? ((ownerReg as any)[cf.id] ?? '-') : '-';
                });
                sheetRows.push(ownerRow);
            }

            teamPlayers.forEach(p => {
                const isPlayerCaptain = (captainName && p.name.trim().toLowerCase() === captainName.trim().toLowerCase()) ||
                                        p.isCaptain ||
                                        (isOwnerCaptain && ownerInPlayers && p.name.trim().toLowerCase() === ownerName.trim().toLowerCase());

                const reg = findPlayerRegistration(p, registrations);
                const row: Record<string, any> = {
                    playerNumber: getPlayerFieldValue(p, reg, 'playerNumber', '-'),
                    name: isPlayerCaptain ? `${p.name} (C)` : p.name,
                    fullName: isPlayerCaptain ? `${p.name} (C)` : p.name,
                    category: p.category || '-',
                    role: p.role || '-',
                    playerType: p.role || '-',
                    soldPrice: p.soldPrice || 0,
                    soldTo: team.name,
                    isTraded: p.isTraded ? 'YES' : 'NO',
                    mobile: getPlayerFieldValue(p, reg, 'mobile', '-'),
                    jerseyName: getPlayerFieldValue(p, reg, 'jerseyName', '-'),
                    jerseyNumber: getPlayerFieldValue(p, reg, 'jerseyNumber', '-'),
                    jerseySize: getPlayerFieldValue(p, reg, 'jerseySize', '-')
                };
                (regConfig.customFields || []).forEach(cf => {
                    row[`cf_${cf.id}`] = getPlayerFieldValue(p, reg, cf.id, '-');
                });
                sheetRows.push(row);

                const pid = String(p.id);
                if (!seenSoldIds.has(pid)) {
                    seenSoldIds.add(pid);
                    masterRows.push(row);
                }
            });

            if (sheetRows.length > 0) {
                teamSheets.push({
                    sheetName: team.name,
                    columns: uniqueColumns,
                    rows: sheetRows,
                    includeSlNo: true
                });
            }
        });

        const sheetsToWrite: StyledExcelSheetSpec[] = masterRows.length > 0
            ? [{ sheetName: 'Master Summary', columns: uniqueColumns, rows: masterRows, includeSlNo: true }, ...teamSheets]
            : (teamSheets.length > 0 ? teamSheets : [{
                sheetName: 'Summary',
                columns: [{ key: 'message', header: 'Message', align: 'left', minWidth: 30 }],
                rows: [{ message: 'No players sold yet.' }],
                includeSlNo: true
            }]);

        await downloadMultiSheetStyledExcel({
            fileName: `${(auction?.title || 'Auction').replace(/\s+/g, '_')}_Summary.xlsx`,
            sheets: sheetsToWrite
        });
        showNotification("Styled Excel exported successfully!", "success");
    };

    // Captain Code State
    const [showCodeModal, setShowCodeModal] = useState(false);
    const [editCode, setEditCode] = useState<Partial<CaptainCode>>({
        code: '', assignedTo: '', teamName: '', usageLimit: 1, isActive: true, teamCodes: [], teamMaxPlayers: 11, teamUsedCount: 0
    });

    // Image Overlay State
    const [overlayImage, setOverlayImage] = useState<{ 
        url: string, 
        title: string, 
        type: 'PLAYER' | 'REGISTRATION', 
        id: string, 
        field: string 
    } | null>(null);
    const overlayInputRef = useRef<HTMLInputElement>(null);

    // Database Document Optimization & Health State
    const [docSizeInfo, setDocSizeInfo] = useState<{ size: number; isBloated: boolean } | null>(null);
    const [isRepairingDoc, setIsRepairingDoc] = useState(false);
    const repairAttemptedRef = useRef(false);

    useEffect(() => {
        if (!id) return;
        const unsubAuction = db.collection('auctions').doc(id).onSnapshot(async doc => {
            if (doc.exists) {
                const data = doc.data() as any;
                const rawSize = getUtf8ByteSize(data);
                const hasBloated = FORBIDDEN_BLOATED_AUCTION_FIELDS.some(k => data[k] !== undefined);
                const needsOptimization = hasBloated || rawSize > 780000;
                setDocSizeInfo({ size: rawSize, isBloated: needsOptimization });

                // Automatic recovery if doc has forbidden bloated arrays OR exceeds 780 KB (e.g. Base64 history/showcase bloat)
                // Guard with repairAttemptedRef so it NEVER enters an infinite loop in onSnapshot!
                if (needsOptimization && !repairAttemptedRef.current) {
                    repairAttemptedRef.current = true;
                    console.warn(`[SM SPORTS] Auto-repairing bloated auction document (${(rawSize/1024).toFixed(1)} KB)...`);
                    try {
                        const repairResult = await safeSaveAuctionDocument(id, {}, db);
                        setDocSizeInfo({ size: repairResult.cleanSize, isBloated: false });
                        if (repairResult.prunedBytes > 0) {
                            showNotification(`Database Auto-Optimized: Purged ${(repairResult.prunedBytes / 1024).toFixed(1)} KB of redundant data.`, "success");
                        }
                    } catch (repairErr) {
                        console.error("Auto repair error:", repairErr);
                    }
                }

                setAuction(data as AuctionSetup);
                if (data.registrationConfig) setRegConfig({ ...DEFAULT_REG_CONFIG, ...data.registrationConfig });
                setSettingsForm({
                    title: data.title || '', 
                    fullTournamentName: data.fullTournamentName || '',
                    season: data.season || '',
                    date: data.date === 'TBD' ? '' : (data.date || ''), 
                    matchesDate: data.matchesDate || '',
                    sport: data.sport || '', 
                    venue: data.venue || '',
                    eventVenue: data.eventVenue || '',
                    purseValue: data.purseValue || 0,
                    basePrice: data.basePrice || 0, 
                    bidIncrement: data.bidIncrement || 0, 
                    playersPerTeam: data.playersPerTeam || 0, 
                    totalTeams: data.totalTeams || 0,
                    logoUrl: data.logoUrl || '',
                    dateTBD: data.date === 'TBD' || !!data.dateTBD,
                    unlimitedPurse: !!data.unlimitedPurse,
                    autoReserveFunds: !!data.autoReserveFunds,
                    auctionType: (data.auctionType || 'BIDDING') as 'BIDDING' | 'DRAFT_BOARD'
                });
                if (data.slabs) setSlabs(data.slabs);
            }
            setLoading(false);
        }, (err) => {
            console.error("Auction manage listener error:", err);
            setLoading(false);
        });

        const unsubTeams = db.collection('auctions').doc(id).collection('teams').onSnapshot(s => {
            setTeams(s.docs.map(d => ({id: d.id, ...d.data()}) as Team));
            setTeamsLoaded(true);
        }, () => setTeamsLoaded(true));
        const unsubPlayers = db.collection('auctions').doc(id).collection('players').onSnapshot(s => {
            setPlayers(s.docs.map(d => ({id: d.id, ...d.data()}) as Player));
            setPlayersLoaded(true);
        }, () => setPlayersLoaded(true));
        const unsubCats = db.collection('auctions').doc(id).collection('categories').onSnapshot(s => {
            setCategories(s.docs.map(d => ({id: d.id, ...d.data()}) as AuctionCategory));
            setCategoriesLoaded(true);
        }, () => setCategoriesLoaded(true));
        const unsubRoles = db.collection('auctions').doc(id).collection('roles').onSnapshot(s => {
            setRoles(s.docs.map(d => ({id: d.id, ...d.data()}) as PlayerRole));
            setRolesLoaded(true);
        }, () => setRolesLoaded(true));
        const unsubSponsors = db.collection('auctions').doc(id).collection('sponsors').onSnapshot(s => {
            setSponsors(s.docs.map(d => ({id: d.id, ...d.data()}) as Sponsor));
            setSponsorsLoaded(true);
        }, () => setSponsorsLoaded(true));
        const unsubRegs = db.collection('auctions').doc(id).collection('registrations').onSnapshot(s => {
            const list = s.docs.map(d => {
                const raw: any = d.data() || {};
                const resolvedProfile = raw.profilePic || raw.photoUrl || raw.photo || '';
                const resolvedPayment = raw.paymentScreenshot || raw.paymentScreenshotUrl || '';
                return {
                    ...raw,
                    id: d.id,
                    profilePic: resolvedProfile,
                    photoUrl: raw.photoUrl || resolvedProfile,
                    paymentScreenshot: resolvedPayment,
                } as RegisteredPlayer;
            });
            list.sort((a: any, b: any) => (b.submittedAt || b.draftUpdatedAt || 0) - (a.submittedAt || a.draftUpdatedAt || 0));
            setRegistrations(list);
            setRegistrationsLoaded(true);
        }, (err) => {
            console.error("Registrations listener error:", err);
            setRegistrationsLoaded(true);
        });
        const unsubWaitlist = db.collection('auctions').doc(id).collection('waitlist').onSnapshot(s => {
            setWaitlist(s.docs.map(d => ({id: d.id, ...d.data()})));
            setWaitlistLoaded(true);
        }, () => setWaitlistLoaded(true));
        const unsubCodes = db.collection('auctions').doc(id).collection('captainCodes').onSnapshot(s => {
            setCaptainCodes(s.docs.map(d => ({id: d.id, ...d.data()}) as CaptainCode));
            setCaptainCodesLoaded(true);
        }, () => setCaptainCodesLoaded(true));
        const unsubRegCodes = db.collection('auctions').doc(id).collection('registrationCodes').onSnapshot(s => {
            setRegistrationCodes(s.docs.map(d => ({id: d.id, ...d.data()}) as RegistrationCode));
            setRegistrationCodesLoaded(true);
        }, () => setRegistrationCodesLoaded(true));

        const unsubBranding = db.collection('appConfig').doc('globalSettings').onSnapshot(doc => {
            if (doc.exists) {
                const data = doc.data();
                setSystemBranding({
                    logo: data?.systemLogoUrl || '',
                    tagline: data?.systemTagline || 'Your streaming partner'
                });
            }
        }, () => {});

        return () => {
            unsubAuction(); unsubTeams(); unsubPlayers(); unsubCats(); unsubRoles(); unsubSponsors(); unsubRegs(); unsubWaitlist(); unsubCodes(); unsubRegCodes(); unsubBranding();
        };
    }, [id]);

    const findMatchingRegForSync = (p: Player): RegisteredPlayer | undefined => {
        const direct = findPlayerRegistration(p, registrations);
        if (direct) return direct;

        // Secondary fallback: match unique normalized phone number
        const pPhone = normalizePhone10(p.mobile);
        if (pPhone.length >= 7) {
            const phoneHits = registrations.filter(r => normalizePhone10(r.mobile) === pPhone);
            if (phoneHits.length === 1) return phoneHits[0];
        }

        // Tertiary fallback: if missing details and player has a unique first-name + surname prefix or reverse token match
        const cleanTokens = String(p.name || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(t => t.length >= 3);
        if (cleanTokens.length > 0) {
            const tokenHits = registrations.filter(r => {
                const rName = String(r.fullName || '').toLowerCase();
                return cleanTokens.every(tok => rName.includes(tok));
            });
            if (tokenHits.length === 1) return tokenHits[0];
        }
        return undefined;
    };

    const syncPlayersFromRegistrations = async (manualTrigger: boolean = false) => {
        if (!id || !playersLoaded || !registrationsLoaded || registrations.length === 0) return;
        if (manualTrigger) setIsSyncingPlayers(true);

        try {
            const updatesToCommit: { docId: string; patch: Record<string, any> }[] = [];
            const customFieldDefs = regConfig.customFields || [];

            for (const p of players) {
                const key = `${p.id}::${p.registrationId || ''}::${p.mobile || ''}`;
                if (!manualTrigger && autoSyncedPlayerKeysRef.current.has(key)) continue;
                autoSyncedPlayerKeysRef.current.add(key);

                const matchedReg = findMatchingRegForSync(p);
                if (!matchedReg) continue;

                const patch: Record<string, any> = {};
                const isMissing = (val: any) => val === undefined || val === null || String(val).trim() === '';
                const hasRegVal = (val: any) => val !== undefined && val !== null && String(val).trim() !== '';

                if (isMissing(p.registrationId)) patch.registrationId = matchedReg.id;
                if (isMissing(p.mobile) && hasRegVal(matchedReg.mobile)) patch.mobile = matchedReg.mobile;
                if (isMissing((p as any).dob) && hasRegVal(matchedReg.dob)) patch.dob = matchedReg.dob;
                if (isMissing((p as any).gender) && hasRegVal(matchedReg.gender)) patch.gender = matchedReg.gender;
                if (isMissing((p as any).playerNumber) && hasRegVal(matchedReg.playerNumber)) patch.playerNumber = matchedReg.playerNumber;
                if (isMissing(p.jerseyName) && hasRegVal((matchedReg as any).jerseyName)) patch.jerseyName = (matchedReg as any).jerseyName;
                if (isMissing(p.jerseyNumber) && hasRegVal((matchedReg as any).jerseyNumber)) patch.jerseyNumber = (matchedReg as any).jerseyNumber;
                if (isMissing(p.jerseySize) && hasRegVal((matchedReg as any).jerseySize)) patch.jerseySize = (matchedReg as any).jerseySize;
                if (isMissing(p.photoUrl) && hasRegVal(matchedReg.profilePic)) patch.photoUrl = matchedReg.profilePic;

                customFieldDefs.forEach(cf => {
                    if (isMissing((p as any)[cf.id]) && hasRegVal((matchedReg as any)[cf.id])) {
                        patch[cf.id] = (matchedReg as any)[cf.id];
                    }
                });

                if (Object.keys(patch).length > 0) {
                    patch.updatedAt = Date.now();
                    updatesToCommit.push({ docId: String(p.id), patch });
                }
            }

            if (updatesToCommit.length > 0) {
                for (let i = 0; i < updatesToCommit.length; i += 400) {
                    const chunk = updatesToCommit.slice(i, i + 400);
                    const batch = db.batch();
                    chunk.forEach(({ docId, patch }) => {
                        batch.set(db.collection('auctions').doc(id).collection('players').doc(docId), patch, { merge: true });
                    });
                    await batch.commit();
                }
                if (manualTrigger) {
                    showNotification(`Linked phones & auto-filled details for ${updatesToCommit.length} player(s)!`, "success");
                }
            } else if (manualTrigger) {
                showNotification("All matched players already have complete phone, jersey & custom fields.", "success");
            }
        } catch (err: any) {
            console.error("Sync players from registrations error:", err);
            if (manualTrigger) {
                showNotification("Sync failed: " + (err?.message || "Unknown error"), "error");
            }
        } finally {
            if (manualTrigger) setIsSyncingPlayers(false);
        }
    };

    useEffect(() => {
        if (!id || !playersLoaded || !registrationsLoaded) return;
        if (players.length === 0 || registrations.length === 0) return;
        syncPlayersFromRegistrations(false);
    }, [id, playersLoaded, registrationsLoaded, players.length, registrations.length]);

    const handleManualRepairDocument = async () => {
        if (!id) return;
        setIsRepairingDoc(true);
        try {
            const res = await pruneAndRepairAuctionDocument(id, db);
            setDocSizeInfo({ size: res.cleanSize, isBloated: false });
            showNotification(`Document Optimized! Reduced to ${(res.cleanSize / 1024).toFixed(1)} KB (Purged ${(res.prunedBytes / 1024).toFixed(1)} KB of duplicate data).`, "success");
        } catch (err: any) {
            showNotification("Optimization failed: " + err.message, "error");
        } finally {
            setIsRepairingDoc(false);
        }
    };

    const handleSwitchAuctionType = async (type: 'BIDDING' | 'DRAFT_BOARD') => {
        setSettingsForm(prev => ({ ...prev, auctionType: type }));
        if (id) {
            try {
                await safeUpdateAuctionDoc(id, { auctionType: type }, db);
                showNotification(`Auction format switched to ${type === 'DRAFT_BOARD' ? '📋 Category Draft Board' : '🔨 Live Bidding'}!`, "success");
            } catch (err: any) {
                console.error("Error switching auction mode:", err);
                showNotification("Failed to switch format: " + err.message, "error");
            }
        }
    };

    const handleSaveSettings = async () => {
        if (!id) return;
        try {
            let safeSettings = { ...settingsForm };
            if (safeSettings.logoUrl && (safeSettings.logoUrl.startsWith('data:') || safeSettings.logoUrl.startsWith('blob:'))) {
                safeSettings.logoUrl = await uploadImageOrFallback(safeSettings.logoUrl, id, 'auction_logo', 'LOGO');
            }
            const updateData = {
                ...safeSettings,
                date: safeSettings.dateTBD ? 'TBD' : (safeSettings.date || ''),
                slabs: slabs || []
            };
            const cleanSettings = JSON.parse(JSON.stringify(updateData));
            const saveRes = await safeSaveAuctionDocument(id, cleanSettings, db);
            setSettingsForm(safeSettings);
            setDocSizeInfo({ size: saveRes.cleanSize, isBloated: false });
            showNotification(`Settings Saved Successfully! (Size: ${(saveRes.cleanSize / 1024).toFixed(1)} KB)`, "success");
        } catch (e: any) { 
            console.error("Save settings error:", e);
            showNotification("Save failed: " + e.message, "error"); 
        }
    };

    const handleSaveRegistration = async () => {
        if (!id) return;
        try {
            let safeConfig = { ...regConfig };
            if (safeConfig.bannerUrl && (safeConfig.bannerUrl.startsWith('data:') || safeConfig.bannerUrl.startsWith('blob:'))) {
                safeConfig.bannerUrl = await uploadImageOrFallback(safeConfig.bannerUrl, id, 'reg_banner', 'REG_BANNER');
            }
            if (safeConfig.welcomePosterUrl && (safeConfig.welcomePosterUrl.startsWith('data:') || safeConfig.welcomePosterUrl.startsWith('blob:'))) {
                safeConfig.welcomePosterUrl = await uploadImageOrFallback(safeConfig.welcomePosterUrl, id, 'reg_welcome_poster', 'REG_WELCOME_POSTER');
            }
            if (safeConfig.logoUrl && (safeConfig.logoUrl.startsWith('data:') || safeConfig.logoUrl.startsWith('blob:'))) {
                safeConfig.logoUrl = await uploadImageOrFallback(safeConfig.logoUrl, id, 'reg_logo', 'REG_LOGO');
            }
            if (safeConfig.qrCodeUrl && (safeConfig.qrCodeUrl.startsWith('data:') || safeConfig.qrCodeUrl.startsWith('blob:'))) {
                safeConfig.qrCodeUrl = await uploadImageOrFallback(safeConfig.qrCodeUrl, id, 'reg_qr', 'QR');
            }
            if (safeConfig.showcaseImages && Array.isArray(safeConfig.showcaseImages)) {
                safeConfig.showcaseImages = await Promise.all(
                    safeConfig.showcaseImages.slice(0, 10).map(async (img, idx) => {
                        if (img.imageUrl && (img.imageUrl.startsWith('data:') || img.imageUrl.startsWith('blob:'))) {
                            const uploaded = await uploadImageOrFallback(img.imageUrl, id, `reg_showcase_${idx}`, 'REG_BANNER');
                            return { ...img, imageUrl: uploaded };
                        }
                        return img;
                    })
                );
            }
            if (safeConfig.formPopups && Array.isArray(safeConfig.formPopups)) {
                safeConfig.formPopups = await Promise.all(
                    safeConfig.formPopups.slice(0, 20).map(async (p, idx) => {
                        if (p.imageUrl && (p.imageUrl.startsWith('data:') || p.imageUrl.startsWith('blob:'))) {
                            const uploaded = await uploadImageOrFallback(p.imageUrl, id, `reg_popup_${p.id || idx}`, 'REG_BANNER');
                            return { ...p, imageUrl: uploaded };
                        }
                        return p;
                    })
                );
            }
            const cleanConfig = JSON.parse(JSON.stringify(safeConfig));
            const saveRes = await safeSaveAuctionDocument(id, { registrationConfig: cleanConfig }, db);
            setRegConfig(safeConfig);
            setDocSizeInfo({ size: saveRes.cleanSize, isBloated: false });
            showNotification("Registration Settings Saved!", "success");
        } catch (e: any) { showNotification("Failed: " + e.message, "error"); }
    };

    const approvePaidRegistrationList = async (targetRegs: RegisteredPlayer[], opts?: { silent?: boolean }) => {
        if (!id || targetRegs.length === 0) return 0;
        let approvedCount = 0;
        const addedNames = new Set(players.map((p) => String(p.name || '').trim().toLowerCase()).filter(Boolean));
        const addedPhones = new Set(players.map((p) => normalizePhone10(p.mobile)).filter((d) => d.length >= 7));
        const addedRegIds = new Set(players.map((p) => String(p.registrationId || '')).filter(Boolean));

        for (const reg of targetRegs) {
            try {
                await db.collection('auctions').doc(id).collection('registrations').doc(reg.id).update({
                    status: 'APPROVED',
                    isDraft: false
                });

                const normPhone = normalizePhone10(reg.mobile);
                const alreadyExists =
                    addedRegIds.has(reg.id) ||
                    (normPhone.length >= 7 && addedPhones.has(normPhone));

                if (!alreadyExists) {
                    const customFieldValues: Record<string, any> = {};
                    (regConfig.customFields || []).forEach((cf) => {
                        if ((reg as any)[cf.id] !== undefined && (reg as any)[cf.id] !== null) {
                            customFieldValues[cf.id] = (reg as any)[cf.id];
                        }
                    });

                    const newPlayer: Partial<Player> = {
                        name: reg.fullName,
                        photoUrl: reg.profilePic,
                        category: (reg as any).category || 'Standard',
                        role: reg.playerType,
                        basePrice: auction?.basePrice || 0,
                        nationality: 'India',
                        speciality: reg.playerType,
                        registrationId: reg.id,
                        mobile: reg.mobile || '',
                        dob: reg.dob || '',
                        gender: reg.gender || '',
                        ...(reg.playerNumber !== undefined && reg.playerNumber !== null && reg.playerNumber !== '' ? { playerNumber: reg.playerNumber } : {}),
                        jerseyName: (reg as any).jerseyName || '',
                        jerseyNumber: (reg as any).jerseyNumber ?? '',
                        jerseySize: (reg as any).jerseySize || '',
                        ...customFieldValues,
                        stats: { matches: 0, runs: 0, wickets: 0 }
                    };

                    await db.collection('auctions').doc(id).collection('players').add(newPlayer);
                    if (normPhone.length >= 7) addedPhones.add(normPhone);
                    addedRegIds.add(reg.id);
                }
                approvedCount += 1;
            } catch (err: any) {
                console.warn(`Batch approve note for ${reg.fullName}:`, err?.message);
            }
        }

        if (!opts?.silent && approvedCount > 0) {
            showNotification(`Approved ${approvedCount} payment-received player(s) and added them to the Player Pool!`, "success");
        }
        return approvedCount;
    };

    const handleApproveAllPaid = async () => {
        if (!id) return;
        const paidPending = registrations.filter(
            (r) => r.status === 'PENDING' && (r.paymentStatus === 'PAID' || r.paymentStatus === 'COMPLETED')
        );
        if (paidPending.length === 0) {
            showNotification("No pending payment-received registrations to approve.", "success");
            return;
        }
        setIsApprovingAllPaid(true);
        try {
            await approvePaidRegistrationList(paidPending);
        } finally {
            setIsApprovingAllPaid(false);
        }
    };

    useEffect(() => {
        if (!id || !registrationsLoaded || !regConfig?.autoApprove) return;
        const pendingPaid = registrations.filter(
            (r) =>
                r.status === 'PENDING' &&
                (r.paymentStatus === 'PAID' || r.paymentStatus === 'COMPLETED') &&
                !autoApprovingIdsRef.current.has(r.id)
        );
        if (pendingPaid.length === 0) return;

        pendingPaid.forEach((r) => autoApprovingIdsRef.current.add(r.id));
        approvePaidRegistrationList(pendingPaid, { silent: false }).catch(() => {
            pendingPaid.forEach((r) => autoApprovingIdsRef.current.delete(r.id));
        });
    }, [id, registrationsLoaded, regConfig?.autoApprove, registrations]);

    const handleToggleAutoApprove = async (checked: boolean) => {
        if (!id) return;
        try {
            const updatedConfig = { ...regConfig, autoApprove: checked };
            setRegConfig(updatedConfig);
            await safeSaveAuctionDocument(id, { registrationConfig: updatedConfig }, db);
            if (checked) {
                const paidPending = registrations.filter(
                    (r) => r.status === 'PENDING' && (r.paymentStatus === 'PAID' || r.paymentStatus === 'COMPLETED')
                );
                if (paidPending.length > 0) {
                    setIsApprovingAllPaid(true);
                    try {
                        paidPending.forEach((r) => autoApprovingIdsRef.current.add(r.id));
                        const count = await approvePaidRegistrationList(paidPending, { silent: true });
                        showNotification(`Auto Approval Enabled! Approved ${count} payment-received player(s) to the pool.`, "success");
                    } finally {
                        setIsApprovingAllPaid(false);
                    }
                    return;
                }
            }
            showNotification(checked ? "Auto Approval Enabled for all payment-received players!" : "Auto Approval Disabled!", "success");
        } catch (err: any) {
            showNotification("Failed to update auto approval: " + err.message, "error");
        }
    };

    const handleRevertToPending = async (regId: string) => {
        if (!id) return;
        try {
            await db.collection('auctions').doc(id).collection('registrations').doc(regId).update({ status: 'PENDING' });
        } catch (e: any) { showNotification("Revert failed: " + e.message); }
    };

    const handleApproveAndAdd = async (reg: RegisteredPlayer) => {
        if (!id) return;
        try {
            // 1. Update registration status and clear Draft state
            await db.collection('auctions').doc(id).collection('registrations').doc(reg.id).update({ status: 'APPROVED', isDraft: false });
            
            // Check if already in pool (by registrationId or normalized phone)
            const existing = players.find(p =>
                p.registrationId === reg.id ||
                (normalizePhone10(p.mobile).length >= 7 && normalizePhone10(p.mobile) === normalizePhone10(reg.mobile))
            );
            if (existing) {
                const backfill: Record<string, any> = {};
                if (!existing.registrationId) backfill.registrationId = reg.id;
                if (!existing.mobile && reg.mobile) backfill.mobile = reg.mobile;
                if (!(existing as any).dob && reg.dob) backfill.dob = reg.dob;
                if (!(existing as any).gender && reg.gender) backfill.gender = reg.gender;
                if (!(existing as any).playerNumber && reg.playerNumber) backfill.playerNumber = reg.playerNumber;
                if (!existing.jerseyName && (reg as any).jerseyName) backfill.jerseyName = (reg as any).jerseyName;
                if ((existing.jerseyNumber === undefined || existing.jerseyNumber === '') && (reg as any).jerseyNumber !== undefined) backfill.jerseyNumber = (reg as any).jerseyNumber;
                if (!existing.jerseySize && (reg as any).jerseySize) backfill.jerseySize = (reg as any).jerseySize;
                (regConfig.customFields || []).forEach(cf => {
                    if ((existing as any)[cf.id] === undefined && (reg as any)[cf.id] !== undefined) {
                        backfill[cf.id] = (reg as any)[cf.id];
                    }
                });
                if (Object.keys(backfill).length > 0) {
                    await db.collection('auctions').doc(id).collection('players').doc(String(existing.id)).set(backfill, { merge: true });
                }
                showNotification(`${reg.fullName} is already in the player pool (details synced).`);
                return;
            }

            // Copy custom form fields from registration
            const customFieldValues: Record<string, any> = {};
            (regConfig.customFields || []).forEach(cf => {
                if ((reg as any)[cf.id] !== undefined && (reg as any)[cf.id] !== null) {
                    customFieldValues[cf.id] = (reg as any)[cf.id];
                }
            });

            // 2. Add to players collection with full registration link & jersey details
            const newPlayer: Partial<Player> = {
                name: reg.fullName,
                photoUrl: reg.profilePic,
                category: (reg as any).category || 'Standard',
                role: reg.playerType,
                basePrice: auction?.basePrice || 0,
                nationality: 'India',
                speciality: reg.playerType,
                registrationId: reg.id,
                mobile: reg.mobile || '',
                dob: reg.dob || '',
                gender: reg.gender || '',
                ...(reg.playerNumber !== undefined && reg.playerNumber !== null && reg.playerNumber !== '' ? { playerNumber: reg.playerNumber } : {}),
                jerseyName: (reg as any).jerseyName || '',
                jerseyNumber: (reg as any).jerseyNumber ?? '',
                jerseySize: (reg as any).jerseySize || '',
                ...customFieldValues,
                stats: { matches: 0, runs: 0, wickets: 0 }
            };
            
            await db.collection('auctions').doc(id).collection('players').add(newPlayer);
            showNotification(`${reg.fullName} approved and added to player pool!`, "success");
        } catch (e: any) { showNotification("Approval failed: " + e.message); }
    };

    const handleUpdateRegistration = async (updatedReg: RegisteredPlayer) => {
        if (!id) return;
        try {
            const { id: regId, ...data } = updatedReg;
            // Upload any base64 images to Firebase Storage first to prevent exceeding 1MB limit
            const cleanData = await uploadBase64FieldsToStorage(data, id, 'update');
            const safeData = await ensurePayloadWithinLimit(cleanData, 650000);
            await db.collection('auctions').doc(id).collection('registrations').doc(regId).update(safeData);

            // Sync updated registration fields (jersey, contact, custom fields) to linked Player doc if one exists
            const linkedPlayer = players.find(p =>
                p.registrationId === regId ||
                p.name.trim().toLowerCase() === String(updatedReg.fullName || '').trim().toLowerCase()
            );
            if (linkedPlayer) {
                const playerSync: Record<string, any> = {
                    registrationId: regId,
                    mobile: safeData.mobile ?? linkedPlayer.mobile ?? '',
                    dob: safeData.dob ?? (linkedPlayer as any).dob ?? '',
                    gender: safeData.gender ?? (linkedPlayer as any).gender ?? '',
                    jerseyName: safeData.jerseyName ?? linkedPlayer.jerseyName ?? '',
                    jerseyNumber: safeData.jerseyNumber ?? linkedPlayer.jerseyNumber ?? '',
                    jerseySize: safeData.jerseySize ?? linkedPlayer.jerseySize ?? '',
                    updatedAt: Date.now()
                };
                if (safeData.playerNumber !== undefined && safeData.playerNumber !== null && safeData.playerNumber !== '') {
                    playerSync.playerNumber = safeData.playerNumber;
                }
                (regConfig.customFields || []).forEach(cf => {
                    if (safeData[cf.id] !== undefined) {
                        playerSync[cf.id] = safeData[cf.id];
                    }
                });
                await db.collection('auctions').doc(id).collection('players').doc(String(linkedPlayer.id)).set(playerSync, { merge: true });
            }

            setSelectedReg({ ...updatedReg, ...safeData });
            setIsEditingReg(false);
            showNotification("Registration details updated!", "success");
        } catch (e: any) { showNotification("Update failed: " + e.message); }
    };

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: 'MODAL' | 'LOGO' | 'QR' | 'REG_LOGO' | 'REG_BANNER' | 'OVERLAY' | 'REG_WELCOME_POSTER') => {
        if (e.target.files && e.target.files[0]) {
            const file = e.target.files[0];

            if (type === 'OVERLAY' && overlayImage) {
                try {
                    const storageUrl = await uploadImageOrFallback(file, id || 'general', overlayImage.field || 'player_photo', 'PROFILE');
                    if (overlayImage.type === 'PLAYER') {
                        await db.collection('auctions').doc(id).collection('players').doc(overlayImage.id).update({ [overlayImage.field]: storageUrl });
                    } else {
                        await db.collection('auctions').doc(id).collection('registrations').doc(overlayImage.id).update({ [overlayImage.field]: storageUrl });
                        if (selectedReg && selectedReg.id === overlayImage.id) {
                            setSelectedReg({ ...selectedReg, [overlayImage.field]: storageUrl });
                        }
                    }
                    setOverlayImage({ ...overlayImage, url: storageUrl });
                    showNotification("Image updated successfully!", "success");
                } catch (err: any) {
                    showNotification("Update failed: " + err.message);
                }
                return;
            }

            // Immediate local preview for zero-latency UI feedback
            let localPreview = '';
            try {
                localPreview = URL.createObjectURL(file);
                if (type === 'MODAL') setPreviewImage(localPreview);
                if (type === 'LOGO') setSettingsForm(prev => ({ ...prev, logoUrl: localPreview }));
                if (type === 'QR') setRegConfig(prev => ({ ...prev, qrCodeUrl: localPreview }));
                if (type === 'REG_LOGO') setRegConfig(prev => ({ ...prev, logoUrl: localPreview }));
                if (type === 'REG_BANNER') setRegConfig(prev => ({ ...prev, bannerUrl: localPreview }));
                if (type === 'REG_WELCOME_POSTER') setRegConfig(prev => ({ ...prev, welcomePosterUrl: localPreview }));
            } catch (_) {}

            // Upload 100% original file (up to 10MB+) directly to Firebase Storage with original MIME type
            const categoryMap: Record<string, string> = {
                MODAL: 'modal',
                LOGO: 'auction_logo',
                QR: 'reg_qr',
                REG_LOGO: 'reg_logo',
                REG_BANNER: 'reg_banner',
                REG_WELCOME_POSTER: 'reg_welcome_poster'
            };

            try {
                const storageUrl = await uploadImageOrFallback(file, id || 'general', categoryMap[type] || 'asset', type);
                if (storageUrl) {
                    if (type === 'MODAL') setPreviewImage(storageUrl);
                    if (type === 'LOGO') setSettingsForm(prev => ({ ...prev, logoUrl: storageUrl }));
                    if (type === 'QR') setRegConfig(prev => ({ ...prev, qrCodeUrl: storageUrl }));
                    if (type === 'REG_LOGO') setRegConfig(prev => ({ ...prev, logoUrl: storageUrl }));
                    if (type === 'REG_BANNER') setRegConfig(prev => ({ ...prev, bannerUrl: storageUrl }));
                    if (type === 'REG_WELCOME_POSTER') setRegConfig(prev => ({ ...prev, welcomePosterUrl: storageUrl }));
                    showNotification("High-resolution original image uploaded!", "success");
                }
            } catch (err: any) {
                console.warn("Storage upload notice:", err);
            }
        }
    };

    const handleCrudSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!id) return;
        let col = modalType.toLowerCase() + 's';
        if (modalType === 'CATEGORY') col = 'categories';
        
        const originalName = editItem?._originalName || '';
        const linkedRegId = editItem?._linkedRegId || editItem?.registrationId || '';
        const cleanedEditItem: Record<string, any> = { ...editItem };
        delete cleanedEditItem._originalName;
        delete cleanedEditItem._linkedRegId;

        let itemData: Record<string, any> = { 
            ...cleanedEditItem, 
            logoUrl: previewImage || cleanedEditItem.logoUrl || '', 
            photoUrl: previewImage || cleanedEditItem.photoUrl || '', 
            imageUrl: previewImage || cleanedEditItem.imageUrl || '',
            id: cleanedEditItem.id || db.collection('auctions').doc(id).collection(col).doc().id
        };
        Object.keys(itemData).forEach(k => {
            if (itemData[k] === undefined) delete itemData[k];
        });

        try {
            const batch = db.batch();
            
            // Handle Category Renaming Propagation
            if (modalType === 'CATEGORY' && editItem.id) {
                const oldCategory = categories.find(c => c.id === editItem.id);
                if (oldCategory && oldCategory.name !== itemData.name) {
                    const oldName = oldCategory.name;
                    const newName = itemData.name;
                    const oldPrefix = oldName.substring(0, 3).toUpperCase();
                    const newPrefix = newName.substring(0, 3).toUpperCase();

                    // 1. Update all players who were in the old category
                    players.filter(p => p.category === oldName).forEach(p => {
                        batch.update(db.collection('auctions').doc(id).collection('players').doc(String(p.id)), {
                            category: newName,
                            updatedAt: Date.now()
                        });
                    });

                    // 2. Update all arrangement drafts to reflect the new category name in slots
                    const draftsSnap = await db.collection('auctions').doc(id).collection('arrangementDrafts').get();
                    draftsSnap.docs.forEach(draftDoc => {
                        if (draftDoc.id === 'SETTINGS') return;

                        const draftData = draftDoc.data();
                        const draftSlots = draftData.slots || {};
                        const draftCategory = categories.find(c => c.id === draftDoc.id);
                        const isThisDraftAllRounder = draftCategory?.name.toLowerCase() === 'allrounder';
                        
                        let changed = false;
                        const updatedDraftSlots: any = {};

                        Object.entries(draftSlots).forEach(([slotId, slot]: [string, any]) => {
                            let newSlotId = slotId;
                            const newSlot = { ...slot };

                            if (slot.category === oldName) {
                                newSlot.category = newName;
                                changed = true;
                            }

                            if (draftDoc.id === editItem.id && oldPrefix !== newPrefix && !isThisDraftAllRounder) {
                                if (slotId.startsWith(oldPrefix)) {
                                    newSlotId = slotId.replace(oldPrefix, newPrefix);
                                    changed = true;
                                }
                            }
                            
                            if (isThisDraftAllRounder) {
                                if (slotId.startsWith(oldName + "_")) {
                                    newSlotId = slotId.replace(oldName + "_", newName + "_");
                                    changed = true;
                                }
                            }

                            updatedDraftSlots[newSlotId] = newSlot;
                        });

                        if (changed) {
                            batch.update(draftDoc.ref, { slots: updatedDraftSlots });
                        }
                    });
                }
            }

            // Auto-generate GLOBAL Team ID for new teams
            if (modalType === 'TEAM' && !editItem.id) {
                const isAuctionPaid = auction?.isPaid === true || userProfile?.role === UserRole.SUPER_ADMIN;
                if (!isAuctionPaid && teams.length >= 2) {
                    showNotification("Free plan is limited to only 2 teams. Please purchase a plan to add more teams.", "error");
                    return;
                }
                await db.runTransaction(async (transaction) => {
                    const counterRef = db.collection('system').doc('metadata');
                    const counterDoc = await transaction.get(counterRef);
                    
                    let nextId = 10; // Start with T010 as requested
                    if (counterDoc.exists) {
                        const currentCounter = counterDoc.data()?.teamIdCounter || 9;
                        nextId = currentCounter + 1;
                    }
                    
                    itemData.teamCode = `T${nextId.toString().padStart(3, '0')}`;
                    transaction.set(counterRef, { teamIdCounter: nextId }, { merge: true });
                });
            }
            
            if (modalType === 'TEAM') {
                if (itemData.captainId || itemData.captainName) {
                    const targetPlayer = players.find(p => String(p.id) === String(itemData.captainId) || p.name.trim().toLowerCase() === itemData.captainName?.trim().toLowerCase());
                    if (targetPlayer) {
                        itemData.captainId = targetPlayer.id;
                        itemData.captainName = targetPlayer.name;
                        const rawCapPhoto = targetPlayer.photoUrl || itemData.captainPhoto || '';
                        itemData.captainPhoto = (typeof rawCapPhoto === 'string' && rawCapPhoto.startsWith('data:') && rawCapPhoto.length > 60_000)
                            ? await compressImage(rawCapPhoto, 'LOGO')
                            : rawCapPhoto;
                        
                        // Mark player as captain in players collection
                        batch.update(db.collection('auctions').doc(id).collection('players').doc(String(targetPlayer.id)), {
                            isCaptain: true,
                            soldTo: itemData.name,
                            status: 'SOLD',
                            soldPrice: targetPlayer.soldPrice || targetPlayer.basePrice || 0,
                            updatedAt: Date.now()
                        });

                        // Keep team.players array updated & compact (never store Base64 player photos inside team.players)
                        const existingSquad = itemData.players || [];
                        const withoutPlayer = existingSquad.filter((p: any) => String(p.id) !== String(targetPlayer.id));
                        itemData.players = compactTeamPlayersList([...withoutPlayer, {
                            ...targetPlayer,
                            isCaptain: true,
                            soldTo: itemData.name,
                            status: 'SOLD',
                            soldPrice: targetPlayer.soldPrice || targetPlayer.basePrice || 0
                        }]);
                    }
                } else if (itemData.isOwnerCaptain) {
                    itemData.captainId = '';
                    itemData.captainName = itemData.owner || itemData.ownerName || '';
                }
                if (Array.isArray(itemData.players)) {
                    itemData.players = compactTeamPlayersList(itemData.players);
                }
                itemData = await ensurePayloadWithinLimit(itemData, 650000);
            }

            let pendingDraftHistoryUpdate: any[] | null = null;
            if (modalType === 'PLAYER') {
                // Find & permanently link registration record before/after rename or via phone number
                const matchedReg = findPlayerRegistration(
                    {
                        id: itemData.id,
                        registrationId: linkedRegId,
                        name: originalName || itemData.name,
                        mobile: itemData.mobile,
                        playerNumber: itemData.playerNumber,
                        photoUrl: itemData.photoUrl,
                        jerseyName: itemData.jerseyName,
                        jerseyNumber: itemData.jerseyNumber
                    } as any,
                    registrations
                );

                if (matchedReg) {
                    itemData.registrationId = matchedReg.id;
                    const regSyncPayload: Record<string, any> = {
                        fullName: itemData.name,
                        playerType: itemData.role || matchedReg.playerType || '',
                        category: itemData.category || 'Standard',
                        mobile: itemData.mobile !== undefined && String(itemData.mobile).trim() !== '' ? itemData.mobile : (matchedReg.mobile || ''),
                        dob: itemData.dob !== undefined && String(itemData.dob).trim() !== '' ? itemData.dob : (matchedReg.dob || ''),
                        gender: itemData.gender !== undefined && String(itemData.gender).trim() !== '' ? itemData.gender : (matchedReg.gender || ''),
                        jerseyName: itemData.jerseyName !== undefined && String(itemData.jerseyName).trim() !== '' ? itemData.jerseyName : ((matchedReg as any).jerseyName || ''),
                        jerseyNumber: (itemData.jerseyNumber !== undefined && String(itemData.jerseyNumber).trim() !== '') ? itemData.jerseyNumber : ((matchedReg as any).jerseyNumber ?? ''),
                        jerseySize: itemData.jerseySize !== undefined && String(itemData.jerseySize).trim() !== '' ? itemData.jerseySize : ((matchedReg as any).jerseySize || ''),
                        updatedAt: Date.now()
                    };
                    if (itemData.mobile === undefined || String(itemData.mobile).trim() === '') itemData.mobile = matchedReg.mobile || '';
                    if (itemData.dob === undefined || String(itemData.dob).trim() === '') itemData.dob = matchedReg.dob || '';
                    if (itemData.gender === undefined || String(itemData.gender).trim() === '') itemData.gender = matchedReg.gender || '';
                    if (itemData.jerseyName === undefined || String(itemData.jerseyName).trim() === '') itemData.jerseyName = (matchedReg as any).jerseyName || '';
                    if (itemData.jerseyNumber === undefined || String(itemData.jerseyNumber).trim() === '') itemData.jerseyNumber = (matchedReg as any).jerseyNumber ?? '';
                    if (itemData.jerseySize === undefined || String(itemData.jerseySize).trim() === '') itemData.jerseySize = (matchedReg as any).jerseySize || '';

                    if (itemData.playerNumber !== undefined && itemData.playerNumber !== null && String(itemData.playerNumber).trim() !== '') {
                        regSyncPayload.playerNumber = isNaN(Number(itemData.playerNumber)) ? itemData.playerNumber : Number(itemData.playerNumber);
                    } else if (matchedReg.playerNumber !== undefined && matchedReg.playerNumber !== null && String(matchedReg.playerNumber).trim() !== '') {
                        itemData.playerNumber = matchedReg.playerNumber;
                    }
                    if (itemData.photoUrl) {
                        regSyncPayload.profilePic = itemData.photoUrl;
                    }
                    (regConfig.customFields || []).forEach(cf => {
                        if (itemData[cf.id] !== undefined && String(itemData[cf.id]).trim() !== '') {
                            regSyncPayload[cf.id] = itemData[cf.id];
                        } else if ((matchedReg as any)[cf.id] !== undefined && String((matchedReg as any)[cf.id]).trim() !== '') {
                            itemData[cf.id] = (matchedReg as any)[cf.id];
                        }
                    });
                    batch.set(
                        db.collection('auctions').doc(id).collection('registrations').doc(String(matchedReg.id)),
                        regSyncPayload,
                        { merge: true }
                    );
                }

                const matchesTargetPlayer = (item: any) => {
                    if (!item) return false;
                    if (String(item.id) === String(itemData.id)) return true;
                    if (itemData.registrationId && item.registrationId && String(item.registrationId) === String(itemData.registrationId)) return true;
                    const itemNorm = String(item.name || '').trim().toLowerCase();
                    if (!itemNorm) return false;
                    if (itemData.name && itemNorm === String(itemData.name).trim().toLowerCase()) return true;
                    if (originalName && itemNorm === String(originalName).trim().toLowerCase()) return true;
                    return false;
                };

                let assignedTeamObj: Team | undefined;
                if (itemData.status !== 'SOLD' || !itemData.soldTo) {
                    if (itemData.status === 'UNSOLD' || itemData.status === 'POOL' || !itemData.status) {
                        itemData.soldTo = '';
                        itemData.soldToId = '';
                        itemData.teamId = '';
                        itemData.soldPrice = 0;
                    }
                    // Scrub from ALL teams so player can never appear in two teams
                    for (const t of teams) {
                        const hasPlayer = (t.players || []).some(matchesTargetPlayer);
                        if (hasPlayer) {
                            const updatedSquad = (t.players || []).filter((item: any) => !matchesTargetPlayer(item));
                            const teamPayload = await safeBuildTeamUpdatePayload(t, undefined, updatedSquad, { updatedAt: Date.now() });
                            batch.update(db.collection('auctions').doc(id).collection('teams').doc(String(t.id)), teamPayload);
                        }
                    }
                } else {
                    assignedTeamObj = teams.find(t =>
                        (itemData.soldToId && String(t.id) === String(itemData.soldToId)) ||
                        (itemData.teamId && String(t.id) === String(itemData.teamId)) ||
                        t.name === itemData.soldTo ||
                        String(t.id) === String(itemData.soldTo)
                    );
                    if (assignedTeamObj) {
                        itemData.soldTo = assignedTeamObj.name;
                        itemData.soldToId = String(assignedTeamObj.id);
                        itemData.teamId = String(assignedTeamObj.id);

                        const currentSquad = (assignedTeamObj.players || []).filter((item: any) => !matchesTargetPlayer(item));
                        const teamPayload = await safeBuildTeamUpdatePayload(
                            assignedTeamObj,
                            undefined,
                            [...currentSquad, compactTeamPlayerEntry(itemData)],
                            { updatedAt: Date.now() }
                        );
                        batch.update(db.collection('auctions').doc(id).collection('teams').doc(String(assignedTeamObj.id)), teamPayload);

                        // Remove from any other teams so player never remains in previous team
                        for (const ot of teams) {
                            if (String(ot.id) !== String(assignedTeamObj.id)) {
                                const hasOld = (ot.players || []).some(matchesTargetPlayer);
                                if (hasOld) {
                                    const cleanedSquad = (ot.players || []).filter((item: any) => !matchesTargetPlayer(item));
                                    const otherPayload = await safeBuildTeamUpdatePayload(ot, undefined, cleanedSquad, { updatedAt: Date.now() });
                                    batch.update(db.collection('auctions').doc(id).collection('teams').doc(String(ot.id)), otherPayload);
                                }
                            }
                        }
                    }
                }

                const draftHistory = auction?.draftBoardState?.history;
                if (Array.isArray(draftHistory) && draftHistory.length > 0) {
                    const isUnassigned = itemData.status !== 'SOLD';
                    const hasHistoryEntry = draftHistory.some((h: any) => String(h.playerId) === String(itemData.id));
                    if (hasHistoryEntry) {
                        pendingDraftHistoryUpdate = isUnassigned
                            ? draftHistory
                                .filter((h: any) => String(h.playerId) !== String(itemData.id))
                                .map((h: any) => ({ ...h, teamLogo: compactMediaRef(h.teamLogo), playerPhoto: compactMediaRef(h.playerPhoto) }))
                            : draftHistory.map((h: any) => {
                                if (String(h.playerId) === String(itemData.id)) {
                                    return {
                                        ...h,
                                        playerName: itemData.name,
                                        playerRole: itemData.role || h.playerRole || 'Player',
                                        playerCategory: itemData.category || h.playerCategory || 'Standard',
                                        playerPhoto: compactMediaRef(h.playerPhoto),
                                        ...(assignedTeamObj ? {
                                            teamId: String(assignedTeamObj.id),
                                            teamName: assignedTeamObj.name,
                                            teamLogo: compactMediaRef(assignedTeamObj.logoUrl) || compactMediaRef(h.teamLogo) || ''
                                        } : {
                                            teamLogo: compactMediaRef(h.teamLogo)
                                        })
                                    };
                                }
                                return { ...h, teamLogo: compactMediaRef(h.teamLogo), playerPhoto: compactMediaRef(h.playerPhoto) };
                            });
                    }
                }
            }
            
            const docRef = db.collection('auctions').doc(id).collection(col).doc(itemData.id);
            if (editItem.id) {
                batch.set(docRef, itemData, { merge: true });
            } else {
                batch.set(docRef, { ...itemData, createdAt: Date.now() });
            }

            await batch.commit();
            if (pendingDraftHistoryUpdate) {
                await safeUpdateAuctionDoc(id, { 'draftBoardState.history': pendingDraftHistoryUpdate }, db);
            }
            closeModal();
            showNotification(`${modalType} saved and synced successfully!`, "success");
        } catch (err: any) { 
            console.error(err);
            showNotification("Save failed: " + err.message); 
        }
    };

    const [playerSearchQuery, setPlayerSearchQuery] = useState('');
    const [assignSearch, setAssignSearch] = useState('');
    const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);

    const toggleSelectPlayer = (playerId: string) => {
        setSelectedPlayerIds(prev => 
            prev.includes(playerId) 
                ? prev.filter(id => id !== playerId)
                : [...prev, playerId]
        );
    };

    const handleSelectAllVisiblePlayers = () => {
        const visibleIds = filteredPlayers.map(p => String(p.id));
        const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedPlayerIds.includes(id));
        if (allVisibleSelected) {
            setSelectedPlayerIds(prev => prev.filter(id => !visibleIds.includes(id)));
        } else {
            setSelectedPlayerIds(prev => Array.from(new Set([...prev, ...visibleIds])));
        }
    };

    const handleSelectAllPlayers = () => {
        setSelectedPlayerIds(players.map(p => String(p.id)));
    };

    const handleClearPlayerSelection = () => {
        setSelectedPlayerIds([]);
    };

    const filteredPlayers = players
        .filter(p => {
            const q = playerSearchQuery.trim().toLowerCase();
            if (!q) return true;
            const reg = findPlayerRegistration(p, registrations);
            const mobileStr = String(getPlayerFieldValue(p, reg, 'mobile', '') || '').toLowerCase();
            const jerseyNameStr = String(getPlayerFieldValue(p, reg, 'jerseyName', '') || '').toLowerCase();
            const pNum = String(getPlayerFieldValue(p, reg, 'playerNumber', '') || '').toLowerCase();
            return (
                p.name.toLowerCase().includes(q) ||
                p.category.toLowerCase().includes(q) ||
                p.role.toLowerCase().includes(q) ||
                mobileStr.includes(q) ||
                jerseyNameStr.includes(q) ||
                pNum.includes(q)
            );
        })
        .sort((a, b) => {
            const numA = (a as any).playerNumber || 999999;
            const numB = (b as any).playerNumber || 999999;
            if (numA !== numB) return numA - numB;
            return a.name.localeCompare(b.name);
        });

    const handleUpdatePlayerStatus = async (playerId: string | number, newStatus: string) => {
        if (!id) return;
        try {
            const player = players.find(p => String(p.id) === String(playerId));
            const updates: any = {
                status: newStatus,
                updatedAt: Date.now()
            };
            if (newStatus !== 'SOLD') {
                updates.soldTo = '';
                updates.soldToId = '';
                updates.teamId = '';
                updates.soldPrice = 0;
            }
            await db.collection('auctions').doc(id).collection('players').doc(String(playerId)).update(updates);

            // Clean up ANY team's squad array + draft history in Firestore if status changed from SOLD
            if (newStatus !== 'SOLD') {
                const matchP = (item: any) =>
                    String(item.id) === String(playerId) ||
                    (player?.registrationId && item.registrationId && String(item.registrationId) === String(player.registrationId)) ||
                    (player && item.name && item.name.trim().toLowerCase() === player.name.trim().toLowerCase());

                for (const t of teams) {
                    const hasPlayer = (t.players || []).some(matchP);
                    if (hasPlayer) {
                        const updatedSquad = (t.players || []).filter(item => !matchP(item));
                        const tPayload = await safeBuildTeamUpdatePayload(t, undefined, updatedSquad, { updatedAt: Date.now() });
                        await db.collection('auctions').doc(id).collection('teams').doc(String(t.id)).update(tPayload);
                    }
                }

                const draftHistory = auction?.draftBoardState?.history;
                if (Array.isArray(draftHistory) && draftHistory.some((h: any) => String(h.playerId) === String(playerId))) {
                    await safeUpdateAuctionDoc(id, {
                        'draftBoardState.history': draftHistory.filter((h: any) => String(h.playerId) !== String(playerId))
                    }, db);
                }
            }

            showNotification(`Player status updated to ${newStatus}`, 'success');
        } catch (err) {
            console.error(err);
            showNotification('Failed to update status', 'error');
        }
    };

    const handleAssignPlayerToCategory = async (playerId: string | number, categoryName: string) => {
        if (!id) return;
        try {
            await db.collection('auctions').doc(id).collection('players').doc(String(playerId)).update({
                category: categoryName
            });
            showNotification(`Player assigned to ${categoryName}`, "success");
            setAssignSearch('');
        } catch (error) {
            console.error(error);
            showNotification("Failed to assign player");
        }
    };

    const handleRemovePlayerFromCategory = async (playerId: string | number) => {
        if (!id) return;
        try {
            await db.collection('auctions').doc(id).collection('players').doc(String(playerId)).update({
                category: 'Standard'
            });
            showNotification("Player removed from category", "success");
        } catch (error) {
            console.error(error);
            showNotification("Failed to remove player");
        }
    };

    const closeModal = () => {
        setShowModal(false);
        setEditItem(null);
        setPreviewImage('');
    };

    const handleDelete = async (type: string, itemId: string) => {
        const title = type === 'CATEGORIE' ? 'Delete Category' : `Purge ${type}`;
        const message = type === 'CATEGORIE' 
            ? "Are you sure you want to delete this category? All player assignments and arrangement drafts for this category will be reset permanently."
            : `Are you sure you want to purge this ${type.toLowerCase()}? This action cannot be undone.`;

        setConfirmAction({
            title,
            message,
            onConfirm: async () => {
                const batch = db.batch();
                const colName = type.toLowerCase() + 's';
                
                if (type === 'CATEGORIE') {
                    const catId = itemId;
                    const category = categories.find(c => c.id === catId);
                    
                    if (category) {
                        // 1. Reset player categories
                        players.filter(p => p.category === category.name).forEach(p => {
                            batch.update(db.collection('auctions').doc(id!).collection('players').doc(String(p.id)), { 
                                category: 'Standard' 
                            });
                        });
                        
                        // 2. Delete Arrangement Draft
                        batch.delete(db.collection('auctions').doc(id!).collection('arrangementDrafts').doc(catId));
                        
                        // 3. Delete Category
                        batch.delete(db.collection('auctions').doc(id!).collection('categories').doc(catId));
                    }
                } else {
                    batch.delete(db.collection('auctions').doc(id!).collection(colName).doc(itemId));
                }

                try {
                    await batch.commit();
                    showNotification(`${type} deleted successfully`, "success");
                } catch (e: any) {
                    showNotification("Delete failed: " + e.message);
                }
                setConfirmAction(null);
            }
        });
    };

    const handleExcelImport = async (e: React.ChangeEvent<HTMLInputElement>, type: 'TEAM' | 'PLAYER') => {
        const file = e.target.files?.[0];
        if (!file || !id) return;
        
        const reader = new FileReader();
        reader.onload = async (evt) => {
            const bstr = evt.target?.result;
            const wb = XLSX.read(bstr, { type: 'binary' });
            const wsname = wb.SheetNames[0];
            const ws = wb.Sheets[wsname];
            const data: any[] = XLSX.utils.sheet_to_json(ws);
            
            const batch = db.batch();
            const col = type.toLowerCase() + 's';
            
            try {
                let globalTeamIdx = 9; // Default starting point - 1
                if (type === 'TEAM') {
                    const counterDoc = await db.collection('system').doc('metadata').get();
                    if (counterDoc.exists) {
                        globalTeamIdx = counterDoc.data()?.teamIdCounter || 9;
                    }
                }

                data.forEach(row => {
                    const ref = db.collection('auctions').doc(id).collection(col).doc();
                    if (type === 'TEAM') {
                        globalTeamIdx++;
                        const generatedCode = `T${globalTeamIdx.toString().padStart(3, '0')}`;
                        batch.set(ref, { 
                            id: ref.id, 
                            teamCode: row.ID || row.Id || row.teamCode || generatedCode,
                            name: row.Name || row.name, 
                            owner: row.Owner || '', 
                            budget: Number(row.Budget) || settingsForm.purseValue, 
                            players: [], 
                            logoUrl: '',
                            password: String(row.Password || row.password || '').trim()
                        });
                    } else {
                        batch.set(ref, { id: ref.id, name: row.Name || row.name, category: row.Category || 'Standard', role: row.Role || 'All Rounder', basePrice: Number(row.BasePrice) || settingsForm.basePrice, nationality: 'India', photoUrl: '', stats: { matches: 0, runs: 0, wickets: 0 } });
                    }
                });
                
                if (type === 'TEAM') {
                    batch.set(db.collection('system').doc('metadata'), { teamIdCounter: globalTeamIdx }, { merge: true });
                }

                await batch.commit();
                showNotification(`Imported ${data.length} records!`, "success");
            } catch (err: any) {
                console.error(err);
                showNotification("Import failed: " + err.message);
            }
        };
        reader.readAsBinaryString(file);
    };

    const generatePDF = async (onlySelected: boolean = false) => {
        // Use players pool as primary source to reflect edited roles/categories
        // Otherwise fallback to approved registrations if players pool is empty (initial state)
        let activePlayers: any[] = players.length > 0 
            ? players.map(p => {
                const reg = findPlayerRegistration(p, registrations);
                const mergedCustom: Record<string, any> = {};
                (regConfig.customFields || []).forEach(cf => {
                    mergedCustom[cf.id] = getPlayerFieldValue(p, reg, cf.id, '');
                });
                return {
                    ...(reg || {}),
                    ...mergedCustom,
                    id: String(p.id),
                    fullName: p.name,
                    profilePic: p.photoUrl || reg?.profilePic,
                    playerType: p.role || p.speciality,
                    category: p.category,
                    mobile: getPlayerFieldValue(p, reg, 'mobile', ''),
                    dob: getPlayerFieldValue(p, reg, 'dob', ''),
                    gender: getPlayerFieldValue(p, reg, 'gender', ''),
                    jerseyName: getPlayerFieldValue(p, reg, 'jerseyName', ''),
                    jerseyNumber: getPlayerFieldValue(p, reg, 'jerseyNumber', ''),
                    jerseySize: getPlayerFieldValue(p, reg, 'jerseySize', ''),
                    playerNumber: getPlayerFieldValue(p, reg, 'playerNumber', undefined),
                    submittedAt: reg?.submittedAt || 0,
                    status: 'APPROVED' // Since they are in the players pool
                };
            }) 
            : registrations.filter(r => r.status === 'APPROVED');

        if (onlySelected) {
            if (selectedPlayerIds.length === 0) {
                showNotification("No players selected. Please select players using the checkboxes in the table.", "error");
                return;
            }
            activePlayers = activePlayers.filter(p => selectedPlayerIds.includes(String(p.id)));
        }

        if (activePlayers.length === 0) {
            showNotification(onlySelected ? "No selected players to export." : "No approved players to export.");
            return;
        }
        setIsGeneratingPDF(true);
        isPdfCancelled.current = false;
        setPdfProgress(2);
        await new Promise(r => setTimeout(r, 0));

        const doc = new jsPDF('p', 'mm', 'a4');

        // Fetch category mapping if categorized export is enabled (bounded by 5s timeout so slow Firestore cannot stall at 2%)
        let playerCategoryMap: { [playerId: string]: string } = {};
        if (exportCategorizedPDF) {
            try {
                const withFetchTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
                    Promise.race([p, new Promise<null>(resolve => setTimeout(() => resolve(null), ms))]);

                const [catsSnap, draftsSnap] = await Promise.all([
                    withFetchTimeout(db.collection('auctions').doc(id).collection('categories').get(), 5000),
                    withFetchTimeout(db.collection('auctions').doc(id).collection('arrangementDrafts').get(), 5000),
                ]);

                const catNames: { [id: string]: string } = {};
                categories.forEach(c => {
                    catNames[c.id] = c.name;
                });
                if (catsSnap) {
                    catsSnap.docs.forEach(d => {
                        catNames[d.id] = d.data().name;
                    });
                }

                if (draftsSnap) {
                    draftsSnap.docs.forEach(doc => {
                        if (doc.id === 'SETTINGS') return;
                        const data = doc.data();
                        const slots = data.slots || {};
                        const categoryName = catNames[doc.id] || 'Other';
                        Object.values(slots).forEach((slot: any) => {
                            if (slot.playerId) {
                                playerCategoryMap[String(slot.playerId)] = categoryName;
                            }
                        });
                    });
                }
            } catch (e) {
                console.error("Failed to map categories for PDF:", e);
            }
        }

        const pdfContainer = document.createElement('div');
        pdfContainer.style.position = 'fixed';
        pdfContainer.style.left = '-9999px';
        pdfContainer.style.top = '0';
        pdfContainer.style.width = '210mm'; // A4 width
        document.body.appendChild(pdfContainer);

        try {
            // Group and Sort players
            let sortedRegistrations = [...activePlayers];
            
            if (exportCategorizedPDF) {
                const categoryOrder: { [name: string]: number } = {};
                [...categories].sort((a, b) => (a.order || 0) - (b.order || 0)).forEach((cat, idx) => {
                    categoryOrder[cat.name] = idx;
                });

                sortedRegistrations.sort((a, b) => {
                    const catA = playerCategoryMap[a.id] || a.category || 'Uncategorized';
                    const catB = playerCategoryMap[b.id] || b.category || 'Uncategorized';
                    
                    if (catA !== catB) {
                        const orderA = categoryOrder[catA] ?? 999;
                        const orderB = categoryOrder[catB] ?? 999;
                        if (orderA !== orderB) return orderA - orderB;
                    }

                    const numA = (a.playerNumber !== undefined && a.playerNumber !== null && a.playerNumber !== "") ? Number(a.playerNumber) : 999999;
                    const numB = (b.playerNumber !== undefined && b.playerNumber !== null && b.playerNumber !== "") ? Number(b.playerNumber) : 999999;
                    if (numA !== numB) return numA - numB;
                    return (a.submittedAt || 0) - (b.submittedAt || 0);
                });
            } else {
                sortedRegistrations.sort((a, b) => {
                    const numA = (a.playerNumber !== undefined && a.playerNumber !== null && a.playerNumber !== "") ? Number(a.playerNumber) : 999999;
                    const numB = (b.playerNumber !== undefined && b.playerNumber !== null && b.playerNumber !== "") ? Number(b.playerNumber) : 999999;
                    if (numA !== numB) return numA - numB;
                    return (a.submittedAt || 0) - (b.submittedAt || 0);
                });
            }

            const actualPlayersPerPage = playersPerPage === 'LIST' ? 13 : (playersPerPage as number);
            
            interface PDFPageData {
                category: string;
                players: any[];
                globalStartIndex: number;
            }

            const buildManageListMeasureHtml = (
                reg: any,
                playerNum: string | number,
                showHeader: boolean,
                currentCat: string
            ) => {
                const extraFields = [
                    { id: 'jerseyName', label: 'Jersey Name', value: reg.jerseyName },
                    { id: 'jerseyNumber', label: 'Jersey Number', value: reg.jerseyNumber },
                    { id: 'jerseySize', label: 'Jersey Size', value: reg.jerseySize },
                    ...(regConfig.customFields || []).map(f => ({ id: `cf_${f.id}`, label: f.label, value: (reg as any)[f.id] }))
                ].filter(f => selectedFields.includes(f.id));

                const headerHtml = showHeader
                    ? `<div style="padding: 2mm 4mm; background: #3b82f6; border-radius: 1.5mm; font-size: 9pt; font-weight: 900; text-transform: uppercase; letter-spacing: 1px; margin-top: 1mm; margin-bottom: 1mm; flex-shrink: 0; font-family: sans-serif;">Category: ${currentCat}</div>`
                    : '';

                const rowHtml = `
                    <div style="
                        border: 1px solid #f1f5f9;
                        border-radius: 2mm;
                        padding: 1.6mm 3.5mm;
                        display: flex;
                        align-items: center;
                        gap: 4mm;
                        flex-shrink: 0;
                        box-sizing: border-box;
                        font-family: sans-serif;
                    ">
                        <div style="font-size: 10pt; font-weight: 900; width: 10mm;">#${playerNum}</div>
                        ${selectedFields.includes('profilePic') ? `<div style="width: 10mm; height: 10mm; flex-shrink: 0;"></div>` : ''}
                        <div style="flex: 1; min-width: 0;">
                            ${selectedFields.includes('fullName') ? `<h3 style="margin: 0; font-size: 10pt; font-weight: 900; text-transform: uppercase; line-height: 1.2; padding: 0.5mm 0;">${reg.fullName}</h3>` : ''}
                            <p style="margin: 0; font-size: 7pt; font-weight: 700;">
                                ${[
                                    selectedFields.includes('playerType') ? reg.playerType : null,
                                    selectedFields.includes('mobile') ? reg.mobile : null
                                ].filter(Boolean).join(' • ')}
                            </p>
                        </div>
                        <div style="display: flex; gap: 4mm; flex-wrap: wrap; justify-content: flex-end;">
                            ${extraFields.slice(0, 8).map(field => `
                                <div style="text-align: right; min-width: 15mm;">
                                    <p style="margin: 0; font-size: 5pt; font-weight: 900; text-transform: uppercase;">${field.label}</p>
                                    <p style="margin: 0; font-size: 8pt; font-weight: 700;">${field.value || '-'}</p>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                `;
                return { headerHtml, rowHtml };
            };

            const packManageMeasuredListPages = (
                items: { reg: any; globalIdx: number }[],
                categoryLabel: string
            ): PDFPageData[] => {
                if (items.length === 0) return [];
                const ruler = document.createElement('div');
                ruler.style.height = '230mm';
                ruler.style.position = 'absolute';
                ruler.style.visibility = 'hidden';

                const measureBox = document.createElement('div');
                measureBox.style.width = '190mm';
                measureBox.style.display = 'flex';
                measureBox.style.flexDirection = 'column';
                measureBox.style.gap = '1.5mm';
                measureBox.style.boxSizing = 'border-box';
                measureBox.style.fontFamily = 'sans-serif';
                measureBox.style.visibility = 'hidden';

                pdfContainer.appendChild(ruler);
                pdfContainer.appendChild(measureBox);
                const maxListPx = ruler.getBoundingClientRect().height || 869;

                const result: PDFPageData[] = [];
                let currentItems: { reg: any; globalIdx: number }[] = [];

                for (const item of items) {
                    const currentCat = playerCategoryMap[item.reg.id] || item.reg.category || 'Uncategorized';
                    const prevItem = currentItems.length > 0 ? currentItems[currentItems.length - 1] : null;
                    const prevCat = prevItem ? (playerCategoryMap[prevItem.reg.id] || prevItem.reg.category || 'Uncategorized') : null;
                    const showHeader = exportCategorizedPDF && currentCat !== prevCat;
                    const pNum = (item.reg.playerNumber !== undefined && item.reg.playerNumber !== null && item.reg.playerNumber !== "")
                        ? item.reg.playerNumber
                        : (item.globalIdx + 1);

                    const { headerHtml, rowHtml } = buildManageListMeasureHtml(item.reg, pNum, showHeader, currentCat);
                    const addedNodes: Element[] = [];
                    if (headerHtml) {
                        const tmpH = document.createElement('div');
                        tmpH.innerHTML = headerHtml.trim();
                        if (tmpH.firstElementChild) {
                            measureBox.appendChild(tmpH.firstElementChild);
                            addedNodes.push(measureBox.lastElementChild!);
                        }
                    }
                    const tmpR = document.createElement('div');
                    tmpR.innerHTML = rowHtml.trim();
                    if (tmpR.firstElementChild) {
                        measureBox.appendChild(tmpR.firstElementChild);
                        addedNodes.push(measureBox.lastElementChild!);
                    }

                    if (measureBox.scrollHeight > maxListPx && currentItems.length > 0) {
                        addedNodes.forEach(n => n.remove());
                        result.push({
                            category: categoryLabel,
                            players: currentItems.map(ci => ci.reg),
                            globalStartIndex: currentItems[0].globalIdx
                        });
                        measureBox.innerHTML = '';
                        currentItems = [item];

                        const fresh = buildManageListMeasureHtml(item.reg, pNum, exportCategorizedPDF, currentCat);
                        if (fresh.headerHtml) {
                            const tmpH2 = document.createElement('div');
                            tmpH2.innerHTML = fresh.headerHtml.trim();
                            if (tmpH2.firstElementChild) measureBox.appendChild(tmpH2.firstElementChild);
                        }
                        const tmpR2 = document.createElement('div');
                        tmpR2.innerHTML = fresh.rowHtml.trim();
                        if (tmpR2.firstElementChild) measureBox.appendChild(tmpR2.firstElementChild);
                    } else {
                        currentItems.push(item);
                    }
                }

                if (currentItems.length > 0) {
                    result.push({
                        category: categoryLabel,
                        players: currentItems.map(ci => ci.reg),
                        globalStartIndex: currentItems[0].globalIdx
                    });
                }

                pdfContainer.innerHTML = '';
                return result;
            };
            
            const pagesToRender: PDFPageData[] = [];
            if (sortedRegistrations.length > 0) {
                if (exportCategorizedPDF) {
                    const groups: { [cat: string]: { reg: any, globalIdx: number }[] } = {};
                    const categoriesInOrder: string[] = [];
                    
                    sortedRegistrations.forEach((reg, idx) => {
                        const cat = playerCategoryMap[reg.id] || reg.category || 'Uncategorized';
                        if (!groups[cat]) {
                            groups[cat] = [];
                            categoriesInOrder.push(cat);
                        }
                        groups[cat].push({ reg, globalIdx: idx });
                    });

                    categoriesInOrder.forEach(cat => {
                        const catPlayers = groups[cat];
                        if (playersPerPage === 'LIST') {
                            pagesToRender.push(...packManageMeasuredListPages(catPlayers, cat));
                        } else {
                            const catPages = Math.ceil(catPlayers.length / actualPlayersPerPage);
                            for (let i = 0; i < catPages; i++) {
                                const chunk = catPlayers.slice(i * actualPlayersPerPage, (i + 1) * actualPlayersPerPage);
                                pagesToRender.push({
                                    category: cat,
                                    players: chunk.map(cp => cp.reg),
                                    globalStartIndex: chunk[0].globalIdx
                                });
                            }
                        }
                    });
                } else if (playersPerPage === 'LIST') {
                    pagesToRender.push(
                        ...packManageMeasuredListPages(
                            sortedRegistrations.map((reg, idx) => ({ reg, globalIdx: idx })),
                            'All'
                        )
                    );
                } else {
                    const totalPages = Math.ceil(sortedRegistrations.length / actualPlayersPerPage);
                    for (let i = 0; i < totalPages; i++) {
                        pagesToRender.push({
                            category: 'All',
                            players: sortedRegistrations.slice(i * actualPlayersPerPage, (i + 1) * actualPlayersPerPage),
                            globalStartIndex: i * actualPlayersPerPage
                        });
                    }
                }
            }

            const totalPages = pagesToRender.length;
            const showPhotoCol = selectedFields.includes('profilePic');
            const urlsToPreload: string[] = [];
            if (systemBranding.logo) urlsToPreload.push(systemBranding.logo);
            if (auction?.logoUrl) urlsToPreload.push(auction.logoUrl);
            if (showPhotoCol) {
                for (const reg of sortedRegistrations) {
                    if (reg.profilePic) urlsToPreload.push(reg.profilePic);
                }
            }

            const preloadedMap = urlsToPreload.length > 0
                ? await preloadImagesForPdf(urlsToPreload, {
                    maxDim: playersPerPage === 1 ? 520 : 360,
                    concurrency: 6,
                    isCancelled: () => Boolean(isPdfCancelled.current),
                    onProgress: (done, total) => {
                        setPdfProgress(Math.min(35, 2 + Math.round((done / Math.max(1, total)) * 33)));
                    },
                })
                : new Map<string, string>();
            setPdfProgress(35);

            if (isPdfCancelled.current) {
                throw new Error("PDF_CANCELLED");
            }

            const resolvedSysLogo = systemBranding.logo
                ? preloadedMap.get(systemBranding.logo) || ''
                : '';
            const resolvedAuctionLogo = auction?.logoUrl
                ? preloadedMap.get(auction.logoUrl) || ''
                : '';
            
            for (let pageIndex = 0; pageIndex < totalPages; pageIndex++) {
                if (isPdfCancelled.current) {
                    throw new Error("PDF_CANCELLED");
                }
                const startPct = 35 + Math.round((pageIndex / Math.max(1, totalPages)) * 64);
                setPdfProgress(Math.min(99, startPct));
                if (pageIndex === 0) {
                    await new Promise(r => setTimeout(r, 0));
                }
                
                const { players: rawPageRegs, globalStartIndex } = pagesToRender[pageIndex];
                const pageRegs = showPhotoCol
                    ? rawPageRegs.map((r) => ({
                        ...r,
                        profilePic: r.profilePic
                            ? preloadedMap.get(r.profilePic) ||
                              (r.profilePic.startsWith('data:') || r.profilePic.startsWith('blob:') ? r.profilePic : '')
                            : r.profilePic,
                    }))
                    : rawPageRegs;

                // Determine grid columns based on playersPerPage
                let gridCols = 1;
                let gridRows = '1fr';
                let cardHeight = '235mm';
                
                if (playersPerPage === 1) { gridCols = 1; gridRows = '1fr'; cardHeight = '235mm'; }
                else if (playersPerPage === 2) { gridCols = 1; gridRows = 'repeat(2, 1fr)'; cardHeight = '116mm'; }
                else if (playersPerPage === 4) { gridCols = 2; gridRows = 'repeat(2, 1fr)'; cardHeight = '116mm'; }
                else if (playersPerPage === 6) { gridCols = 2; gridRows = 'repeat(3, 1fr)'; cardHeight = '76mm'; }
                else if (playersPerPage === 9) { gridCols = 3; gridRows = 'repeat(3, 1fr)'; cardHeight = '76mm'; }
                else if (playersPerPage === 'LIST') { gridCols = 1; gridRows = 'none'; cardHeight = 'auto'; }

                const isSinglePage = playersPerPage === 1;

                // Render page content
                pdfContainer.innerHTML = `
                    <div id="pdf-page" style="
                        width: 210mm; 
                        height: 297mm; 
                        padding: 8mm 10mm; 
                        background: ${pdfTheme === 'ADVAYA' ? '#0a0a0a' : '#ffffff'};
                        color: ${pdfTheme === 'ADVAYA' ? '#fbbf24' : '#1f2937'};
                        font-family: sans-serif;
                        box-sizing: border-box;
                        position: relative;
                        overflow: hidden;
                        display: flex;
                        flex-direction: column;
                    ">
                        ${pdfTheme === 'ADVAYA' ? `
                            <div style="position: absolute; top: 0; right: 0; width: 100mm; height: 100mm; background: radial-gradient(circle at top right, rgba(251,191,36,0.05) 0%, transparent 70%); pointer-events: none;"></div>
                            <div style="position: absolute; bottom: 0; left: 0; width: 100mm; height: 100mm; background: radial-gradient(circle at bottom left, rgba(251,191,36,0.05) 0%, transparent 70%); pointer-events: none;"></div>
                        ` : ''}

                        <!-- Header -->
                        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid ${pdfTheme === 'ADVAYA' ? '#fbbf24' : '#3b82f6'}; padding: 0 0 3mm 0; margin-bottom: 4mm; position: relative; z-index: 10; height: 25mm; flex-shrink: 0; box-sizing: border-box;">
                            <div style="display: flex; align-items: center; gap: 5mm;">
                                ${resolvedSysLogo ? `<div style="height: 18mm; width: 18mm; border-radius: 2mm; overflow: hidden; display: flex; align-items: center; justify-content: center; flex-shrink: 0;"><img src="${resolvedSysLogo}" referrerpolicy="no-referrer" style="${getPdfFittedImageStyle(resolvedSysLogo, 18, 18)}" /></div>` : ''}
                                <div style="display: flex; flex-direction: column; justify-content: center;">
                                    <h1 style="margin: 0; font-size: 22pt; font-weight: 900; text-transform: uppercase; letter-spacing: -0.5px; color: ${pdfTheme === 'ADVAYA' ? '#fbbf24' : '#1f2937'}; line-height: 1;">SM SPORTS</h1>
                                    <p style="margin: 1mm 0 0 0; font-size: 10pt; font-weight: 700; opacity: 0.9; text-transform: uppercase; letter-spacing: 1.5px;">${systemBranding.tagline}</p>
                                </div>
                            </div>
                            <div style="text-align: right; display: flex; align-items: center; gap: 5mm;">
                                <div style="display: flex; flex-direction: column; justify-content: center;">
                                    <h2 style="margin: 0; font-size: 15pt; font-weight: 900; text-transform: uppercase; color: ${pdfTheme === 'ADVAYA' ? '#fbbf24' : '#1f2937'}; line-height: 1;">${auction?.title || 'Tournament'}</h2>
                                    <p style="margin: 1mm 0 0 0; font-size: 9pt; font-weight: 700; opacity: 0.7; text-transform: uppercase; letter-spacing: 1px;">Official Player List</p>
                                </div>
                                ${resolvedAuctionLogo ? `<div style="height: 18mm; width: 18mm; overflow: hidden; display: flex; align-items: center; justify-content: center; flex-shrink: 0;"><img src="${resolvedAuctionLogo}" referrerpolicy="no-referrer" style="${getPdfFittedImageStyle(resolvedAuctionLogo, 18, 18)}" /></div>` : ''}
                            </div>
                        </div>

                        <!-- Players Grid -->
                        <div style="
                            height: 236mm;
                            max-height: 236mm;
                            display: ${playersPerPage === 'LIST' ? 'flex' : 'grid'};
                            ${playersPerPage === 'LIST' ? 'flex-direction: column;' : ''}
                            grid-template-columns: repeat(${gridCols}, 1fr);
                            grid-template-rows: ${gridRows};
                            gap: ${playersPerPage === 'LIST' ? '1.5mm' : '2mm'};
                            align-content: start;
                            min-height: 0;
                            box-sizing: border-box;
                            overflow: hidden;
                        ">
                            ${pageRegs.map((reg, idx) => {
                                const currentCat = playerCategoryMap[reg.id] || reg.category || 'Uncategorized';
                                // Show category header only if category changed
                                const prevReg = idx > 0 ? pageRegs[idx - 1] : null;
                                const prevCat = prevReg ? (playerCategoryMap[prevReg.id] || prevReg.category || 'Uncategorized') : null;
                                const showHeader = exportCategorizedPDF && currentCat !== prevCat;

                                const playerNum = (reg.playerNumber !== undefined && reg.playerNumber !== null && reg.playerNumber !== "") ? reg.playerNumber : (globalStartIndex + idx + 1);
                                const isDense = (typeof playersPerPage === 'number' && playersPerPage > 4) || playersPerPage === 'LIST';
                                const isSingle = playersPerPage === 1;
                                const isList = playersPerPage === 'LIST';

                                 const extraFieldsToDisplay = [
                                    { id: 'jerseyName', label: 'Jersey Name', value: reg.jerseyName },
                                    { id: 'jerseyNumber', label: 'Jersey Number', value: reg.jerseyNumber },
                                    { id: 'jerseySize', label: 'Jersey Size', value: reg.jerseySize },
                                    ...(regConfig.customFields || []).map(f => ({ id: `cf_${f.id}`, label: f.label, value: (reg as any)[f.id] }))
                                ].filter(f => selectedFields.includes(f.id));

                                let itemHtml = '';

                                if (isList) {
                                    itemHtml = `
                                    <div style="
                                        background: ${pdfTheme === 'ADVAYA' ? 'rgba(251,191,36,0.03)' : '#f9fafb'};
                                        border: 1px solid ${pdfTheme === 'ADVAYA' ? 'rgba(251,191,36,0.1)' : '#f1f5f9'};
                                        border-radius: 2mm;
                                        padding: 1.6mm 3.5mm;
                                        display: flex;
                                        align-items: center;
                                        gap: 4mm;
                                        flex-shrink: 0;
                                        box-sizing: border-box;
                                    ">
                                        <div style="font-size: 10pt; font-weight: 900; width: 10mm; color: ${pdfTheme === 'ADVAYA' ? '#fbbf24' : '#3b82f6'};">#${playerNum}</div>
                                        ${selectedFields.includes('profilePic') ? `
                                            <div style="width: 10mm; height: 10mm; border-radius: 1mm; overflow: hidden; flex-shrink: 0; background: #e2e8f0; display: flex; align-items: center; justify-content: center;">
                                                ${reg.profilePic ? `
                                                    <img src="${reg.profilePic}" referrerpolicy="no-referrer" style="${getPdfFittedImageStyle(reg.profilePic, 10, 10)}" />
                                                ` : `
                                                    <span style="font-size: 6pt; font-weight: bold; color: #94a3b8; font-family: sans-serif;">${reg.fullName ? reg.fullName.charAt(0).toUpperCase() : '?'}</span>
                                                `}
                                            </div>
                                        ` : ''}
                                        <div style="flex: 1; min-width: 0;">
                                            ${selectedFields.includes('fullName') ? `<h3 style="margin: 0; font-size: 10pt; font-weight: 900; text-transform: uppercase; line-height: 1.2; padding: 0.5mm 0;">${reg.fullName}</h3>` : ''}
                                            <p style="margin: 0; font-size: 7pt; font-weight: 700; opacity: 0.6;">
                                                ${[
                                                    selectedFields.includes('playerType') ? reg.playerType : null,
                                                    selectedFields.includes('mobile') ? reg.mobile : null
                                                ].filter(Boolean).join(' • ')}
                                            </p>
                                        </div>
                                        <div style="display: flex; gap: 4mm; flex-wrap: wrap; justify-content: flex-end;">
                                            ${extraFieldsToDisplay.slice(0, 8).map(field => `
                                                <div style="text-align: right; min-width: 15mm;">
                                                    <p style="margin: 0; font-size: 5pt; font-weight: 900; opacity: 0.5; text-transform: uppercase;">${field.label}</p>
                                                    <p style="margin: 0; font-size: 8pt; font-weight: 700;">${field.value || '-'}</p>
                                                </div>
                                            `).join('')}
                                        </div>
                                    </div>
                                    `;
                                } else {
                                    itemHtml = `
                                    <div style="
                                        background: ${pdfTheme === 'ADVAYA' ? '#0f172a' : '#ffffff'};
                                        border: 2px solid ${pdfTheme === 'ADVAYA' ? 'rgba(251,191,36,0.2)' : '#e2e8f0'};
                                        border-radius: ${isSingle ? '10mm' : '3.5mm'};
                                        padding: ${isSingle ? '8mm 10mm' : isDense ? '3mm' : '5.5mm'};
                                        display: flex;
                                        flex-direction: column;
                                        justify-content: space-between;
                                        position: relative;
                                        overflow: hidden;
                                        height: ${cardHeight};
                                        box-sizing: border-box;
                                        box-shadow: ${pdfTheme === 'ADVAYA' ? 'none' : '0 4px 6px -1px rgb(0 0 0 / 0.05)'};
                                    ">
                                        ${selectedFields.includes('playerNumber') ? `
                                            <div style="position: absolute; top: 0; right: 0; padding: ${isSingle ? '4mm 12mm' : '1.5mm 4mm'}; background: ${pdfTheme === 'ADVAYA' ? '#fbbf24' : '#2563eb'}; color: ${pdfTheme === 'ADVAYA' ? '#000000' : '#ffffff'}; font-size: ${isSingle ? '24pt' : isDense ? '8pt' : '10pt'}; font-weight: 900; border-bottom-left-radius: 3mm; z-index: 5; font-family: monospace;">
                                                #${playerNum}
                                            </div>
                                        ` : ''}
                                        <div style="display: flex; gap: ${isSingle ? '12mm' : '4mm'}; align-items: start;">
                                            ${selectedFields.includes('profilePic') ? (() => {
                                                const boxW = isSingle ? 68 : isDense ? 18 : 30;
                                                const boxH = isSingle ? 80 : isDense ? 22 : 38;
                                                return `
                                                <div style="width: ${boxW}mm; height: ${boxH}mm; border-radius: ${isSingle ? '8mm' : '2.5mm'}; overflow: hidden; border: ${isSingle ? '6px' : '2px'} solid ${pdfTheme === 'ADVAYA' ? '#fbbf2444' : '#e2e8f0'}; flex-shrink: 0; background: ${pdfTheme === 'ADVAYA' ? '#1e293b' : '#f1f5f9'}; display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
                                                    ${reg.profilePic ? `
                                                        <img src="${reg.profilePic}" referrerpolicy="no-referrer" style="${getPdfFittedImageStyle(reg.profilePic, boxW, boxH)}" />
                                                    ` : `
                                                        <span style="font-size: ${isSingle ? '48pt' : '18pt'}; font-weight: 900; color: #94a3b8; font-family: sans-serif;">${reg.fullName ? reg.fullName.charAt(0).toUpperCase() : '?'}</span>
                                                    `}
                                                </div>
                                            `;
                                            })() : ''}
                                            <div style="flex: 1; min-width: 0; display: flex; flex-direction: column;">
                                                ${selectedFields.includes('fullName') ? `
                                                    <h3 style="margin: 0 0 1.5mm 0; font-size: ${isSingle ? '32pt' : isDense ? '8.5pt' : '11.5pt'}; font-weight: 900; text-transform: uppercase; line-height: 1.25; color: ${pdfTheme === 'ADVAYA' ? '#fbbf24' : '#0f172a'}; word-wrap: break-word; overflow-wrap: break-word; word-break: normal; letter-spacing: -0.2px;">
                                                        ${reg.fullName}
                                                    </h3>
                                                ` : ''}
                                                ${selectedFields.includes('playerType') ? `
                                                    <div style="font-size: ${isSingle ? '18pt' : isDense ? '6.5pt' : '8.5pt'}; font-weight: 800; color: ${pdfTheme === 'ADVAYA' ? '#e2e8f0' : '#2563eb'}; text-transform: uppercase; letter-spacing: 0.5px; opacity: 0.9; margin-bottom: 2mm;">
                                                        ${reg.playerType}
                                                        ${exportCategorizedPDF ? `<span style="font-size: 0.85em; opacity: 0.7; margin-left: 2mm; font-weight: 600;">(${currentCat})</span>` : ''}
                                                    </div>
                                                ` : ''}
                                                
                                                <div style="display: flex; flex-wrap: wrap; gap: ${isSingle ? '5mm 8mm' : '2mm 3mm'}; margin-top: ${isSingle ? '6mm' : '1.5mm'}; width: 100%; box-sizing: border-box;">
                                                    ${selectedFields.includes('mobile') ? `
                                                        <div style="width: calc(50% - ${isSingle ? '4mm' : '1.5mm'}); min-width: 0; box-sizing: border-box; position: relative; z-index: 10;">
                                                            <p style="margin: 0; font-size: ${isSingle ? '10pt' : '6.5pt'}; font-weight: 800; color: ${pdfTheme === 'ADVAYA' ? 'rgba(255,255,255,0.45)' : '#64748b'}; text-transform: uppercase; letter-spacing: 0.5px; line-height: 1.2;">Mobile</p>
                                                            <p style="margin: 1mm 0 0 0; font-size: ${isSingle ? '18pt' : isDense ? '7.5pt' : '9.5pt'}; font-weight: 700; color: ${pdfTheme === 'ADVAYA' ? '#ffffff' : '#334155'}; line-height: 1.3; overflow: visible; display: block; word-wrap: break-word;">${reg.mobile || '-'}</p>
                                                        </div>
                                                    ` : ''}
                                                    ${selectedFields.includes('dob') ? `
                                                        <div style="width: calc(50% - ${isSingle ? '4mm' : '1.5mm'}); min-width: 0; box-sizing: border-box; position: relative; z-index: 10;">
                                                            <p style="margin: 0; font-size: ${isSingle ? '10pt' : '6.5pt'}; font-weight: 800; color: ${pdfTheme === 'ADVAYA' ? 'rgba(255,255,255,0.45)' : '#64748b'}; text-transform: uppercase; letter-spacing: 0.5px; line-height: 1.2;">DOB</p>
                                                            <p style="margin: 1mm 0 0 0; font-size: ${isSingle ? '18pt' : isDense ? '7.5pt' : '9.5pt'}; font-weight: 700; color: ${pdfTheme === 'ADVAYA' ? '#ffffff' : '#334155'}; line-height: 1.3; overflow: visible; display: block; word-wrap: break-word;">${reg.dob || '-'}</p>
                                                        </div>
                                                    ` : ''}
                                                    ${selectedFields.includes('gender') ? `
                                                        <div style="width: calc(50% - ${isSingle ? '4mm' : '1.5mm'}); min-width: 0; box-sizing: border-box; position: relative; z-index: 10;">
                                                            <p style="margin: 0; font-size: ${isSingle ? '10pt' : '6.5pt'}; font-weight: 800; color: ${pdfTheme === 'ADVAYA' ? 'rgba(255,255,255,0.45)' : '#64748b'}; text-transform: uppercase; letter-spacing: 0.5px; line-height: 1.2;">Gender</p>
                                                            <p style="margin: 1mm 0 0 0; font-size: ${isSingle ? '18pt' : isDense ? '7.5pt' : '9.5pt'}; font-weight: 700; color: ${pdfTheme === 'ADVAYA' ? '#ffffff' : '#334155'}; line-height: 1.3; overflow: visible; display: block; word-wrap: break-word;">${reg.gender || '-'}</p>
                                                        </div>
                                                    ` : ''}
                                                    ${selectedFields.includes('status') ? `
                                                        <div style="width: calc(50% - ${isSingle ? '4mm' : '1.5mm'}); min-width: 0; box-sizing: border-box; position: relative; z-index: 10;">
                                                            <p style="margin: 0; font-size: ${isSingle ? '10pt' : '6.5pt'}; font-weight: 800; color: ${pdfTheme === 'ADVAYA' ? 'rgba(255,255,255,0.45)' : '#64748b'}; text-transform: uppercase; letter-spacing: 0.5px; line-height: 1.2;">Status</p>
                                                            <p style="margin: 1mm 0 0 0; font-size: ${isSingle ? '18pt' : isDense ? '7.5pt' : '9.5pt'}; font-weight: 900; color: ${reg.status === 'APPROVED' ? '#10b981' : '#f59e0b'}; line-height: 1.3; overflow: visible; display: block; word-wrap: break-word;">${reg.status || '-'}</p>
                                                        </div>
                                                    ` : ''}
                                                </div>
                                            </div>
                                        </div>

                                        <div style="display: flex; flex-wrap: wrap; gap: ${isSingle ? '6mm 8mm' : '3mm 4mm'}; padding-top: ${isSingle ? '8mm' : '3mm'}; border-top: 1.5px dashed ${pdfTheme === 'ADVAYA' ? 'rgba(251,191,36,0.2)' : '#cbd5e1'}; margin-top: auto; width: 100%; box-sizing: border-box;">
                                            ${extraFieldsToDisplay.slice(0, 8).map(field => `
                                                <div style="width: calc(33.333% - ${isSingle ? '6mm' : '3mm'}); min-width: 0; box-sizing: border-box; position: relative; z-index: 10; display: flex; flex-direction: column;">
                                                    <p style="margin: 0; font-size: ${isSingle ? '10pt' : '6.5pt'}; font-weight: 800; color: ${pdfTheme === 'ADVAYA' ? 'rgba(255,255,255,0.45)' : '#64748b'}; text-transform: uppercase; letter-spacing: 0.5px; line-height: 1.2;">${field.label}</p>
                                                    <p style="margin: 1mm 0 0 0; font-size: ${isSingle ? '16pt' : isDense ? '7.5pt' : '9pt'}; font-weight: 700; color: ${pdfTheme === 'ADVAYA' ? '#fbbf24' : '#1e293b'}; line-height: 1.3; overflow: visible; display: block; word-wrap: break-word;">${field.value || '-'}</p>
                                                </div>
                                            `).join('')}
                                        </div>
                                    </div>
                                    `;
                                }

                                return `
                                    ${showHeader ? `
                                        <div style="grid-column: 1 / -1; padding: 2mm 4mm; background: ${pdfTheme === 'ADVAYA' ? '#fbbf24' : '#3b82f6'}; color: ${pdfTheme === 'ADVAYA' ? '#000000' : '#ffffff'}; border-radius: 1.5mm; font-size: 9pt; font-weight: 900; text-transform: uppercase; letter-spacing: 1px; margin-top: 1mm; margin-bottom: ${isList ? '1mm' : '2mm'}; flex-shrink: 0; box-shadow: 0 2px 4px rgba(0,0,0,0.1);">
                                            Category: ${currentCat}
                                        </div>
                                    ` : ''}
                                    ${itemHtml}
                                `;
                            }).join('')}
                        </div>

                        <!-- Footer -->
                        <div style="margin-top: auto; padding-top: 2.5mm; border-top: 1px solid ${pdfTheme === 'ADVAYA' ? 'rgba(251,191,36,0.1)' : '#f1f5f9'}; display: flex; justify-content: space-between; align-items: center; opacity: 0.6; position: relative; z-index: 10; flex-shrink: 0; height: 12mm; box-sizing: border-box;">
                            <div>
                                <p style="font-size: 8pt; font-weight: 900; text-transform: uppercase; letter-spacing: 1px; margin: 0;">Generated by SM Sports Registry</p>
                                <p style="font-size: 7pt; font-weight: 700; margin: 0.5mm 0 0 0;">Official Tournament Document • ${new Date().toLocaleDateString()}</p>
                            </div>
                            <div style="text-align: right;">
                                <p style="font-size: 9pt; font-weight: 900; margin: 0; color: ${pdfTheme === 'ADVAYA' ? '#fbbf24' : '#3b82f6'};">PAGE ${pageIndex + 1} OF ${totalPages}</p>
                            </div>
                        </div>
                    </div>
                `;

                const canvas = await html2canvas(pdfContainer.querySelector('#pdf-page') as HTMLElement, {
                    scale: 1.5,
                    useCORS: true,
                    logging: false,
                    imageTimeout: 2500,
                    backgroundColor: pdfTheme === 'ADVAYA' ? '#0a0a0a' : '#ffffff',
                    ignoreElements: (el) =>
                        (el.parentElement === document.body && el !== pdfContainer) ||
                        el.tagName === 'STYLE' ||
                        (el.tagName === 'LINK' && (el as HTMLLinkElement).rel === 'stylesheet')
                });

                const imgData = canvas.toDataURL('image/jpeg', 0.85);
                if (pageIndex > 0) doc.addPage();
                doc.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
                const donePct = 35 + Math.round(((pageIndex + 1) / Math.max(1, totalPages)) * 65);
                setPdfProgress(Math.min(100, donePct));
                await new Promise(r => setTimeout(r, 0));
            }

            const filename = onlySelected 
                ? `${auction?.title || 'Tournament'}_Selected_${activePlayers.length}_Players.pdf`
                : `${auction?.title || 'Tournament'}_Registry.pdf`;
            doc.save(filename);
            showNotification(onlySelected ? `PDF with ${activePlayers.length} selected players generated successfully!` : "PDF generated successfully", "success");
        } catch (error: any) {
            if (error.message === "PDF_CANCELLED") {
                showNotification("PDF Export Cancelled", "success");
            } else {
                console.error("PDF Generation Error:", error);
                showNotification("Failed to generate PDF. Check console for details.");
            }
        } finally {
            document.body.removeChild(pdfContainer);
            setIsGeneratingPDF(false);
            isPdfCancelled.current = false;
        }
    };

    const exportPlayersToCSV = async (onlySelected: boolean = false) => {
        let pool = players;
        if (onlySelected) {
            if (selectedPlayerIds.length === 0) {
                showNotification("No players selected.", "error");
                return;
            }
            pool = players.filter(p => selectedPlayerIds.includes(String(p.id)));
        }
        if (pool.length === 0) {
            showNotification(onlySelected ? "No selected players to export." : "No players to export.");
            return;
        }

        const customFields = regConfig.customFields || [];
        const columns: StyledExcelColumn[] = [
            { key: 'playerNumber', header: 'Player #', align: 'center', minWidth: 11 },
            { key: 'name', header: 'Player Name', align: 'left', minWidth: 22 },
            { key: 'mobile', header: 'Mobile', align: 'center', minWidth: 15 },
            { key: 'dob', header: 'DOB', align: 'center', minWidth: 13 },
            { key: 'gender', header: 'Gender', align: 'center', minWidth: 11 },
            { key: 'category', header: 'Category', align: 'center', minWidth: 14 },
            { key: 'role', header: 'Role', align: 'left', minWidth: 16 },
            { key: 'basePrice', header: 'Base Price', align: 'right', minWidth: 13 },
            { key: 'status', header: 'Status', align: 'center', minWidth: 12 },
            { key: 'soldTo', header: 'Sold To', align: 'left', minWidth: 18 },
            { key: 'soldPrice', header: 'Sold Price', align: 'right', minWidth: 13 },
            { key: 'jerseyName', header: 'Jersey Name', align: 'left', minWidth: 18 },
            { key: 'jerseyNumber', header: 'Jersey No.', align: 'center', minWidth: 12 },
            { key: 'jerseySize', header: 'Jersey Size', align: 'center', minWidth: 12 },
            ...customFields.map(cf => ({
                key: `cf_${cf.id}`,
                header: cf.label,
                align: 'left' as const,
                minWidth: 16
            }))
        ];

        const rows = pool.map(p => {
            const reg = findPlayerRegistration(p, registrations);
            const row: Record<string, any> = {
                playerNumber: getPlayerFieldValue(p, reg, 'playerNumber', '-'),
                name: p.name || '-',
                mobile: getPlayerFieldValue(p, reg, 'mobile', '-'),
                dob: getPlayerFieldValue(p, reg, 'dob', '-'),
                gender: getPlayerFieldValue(p, reg, 'gender', '-'),
                category: p.category || '-',
                role: p.role || '-',
                basePrice: p.basePrice || 0,
                status: p.status || 'POOL',
                soldTo: p.soldTo || '-',
                soldPrice: p.soldPrice || 0,
                jerseyName: getPlayerFieldValue(p, reg, 'jerseyName', '-'),
                jerseyNumber: getPlayerFieldValue(p, reg, 'jerseyNumber', '-'),
                jerseySize: getPlayerFieldValue(p, reg, 'jerseySize', '-'),
            };
            customFields.forEach(cf => {
                row[`cf_${cf.id}`] = getPlayerFieldValue(p, reg, cf.id, '-');
            });
            return row;
        });

        await downloadStyledRegistrationExcel({
            fileName: `${onlySelected ? 'SELECTED_' : ''}PLAYERS_${(auction?.title || 'Auction').replace(/\s+/g, '_')}.xlsx`,
            sheetName: 'Player Pool',
            columns,
            rows,
            includeSlNo: true
        });
        showNotification(`Styled Excel exported for ${rows.length} player(s)!`, "success");
    };

    const exportRegistrationsToCSV = async (onlySelected: boolean = false) => {
        let activePlayers: any[] = players.length > 0 
            ? players.map(p => {
                const reg = findPlayerRegistration(p, registrations);
                const mergedCustom: Record<string, any> = {};
                (regConfig.customFields || []).forEach(cf => {
                    mergedCustom[cf.id] = getPlayerFieldValue(p, reg, cf.id, '');
                });
                return {
                    ...(reg || {}),
                    ...mergedCustom,
                    id: String(p.id),
                    fullName: p.name,
                    playerType: p.role || p.speciality,
                    category: p.category,
                    mobile: getPlayerFieldValue(p, reg, 'mobile', ''),
                    dob: getPlayerFieldValue(p, reg, 'dob', ''),
                    gender: getPlayerFieldValue(p, reg, 'gender', ''),
                    jerseyName: getPlayerFieldValue(p, reg, 'jerseyName', ''),
                    jerseyNumber: getPlayerFieldValue(p, reg, 'jerseyNumber', ''),
                    jerseySize: getPlayerFieldValue(p, reg, 'jerseySize', ''),
                    playerNumber: getPlayerFieldValue(p, reg, 'playerNumber', undefined),
                    submittedAt: reg?.submittedAt || 0,
                    status: p.status || 'APPROVED'
                };
            }) 
            : registrations.filter(r => r.status === 'APPROVED');

        if (onlySelected) {
            if (selectedPlayerIds.length === 0) {
                showNotification("No players selected.", "error");
                return;
            }
            activePlayers = activePlayers.filter(p => selectedPlayerIds.includes(String(p.id)));
        }

        if (activePlayers.length === 0) {
            showNotification(onlySelected ? "No selected players to export." : "No approved players to export.");
            return;
        }

        const customFields = regConfig.customFields || [];
        const columns: StyledExcelColumn[] = [];
        const addCol = (colId: string, header: string, align: 'left' | 'center' | 'right' = 'left', minWidth = 14) => {
            if (selectedFields.includes(colId)) columns.push({ key: colId, header, align, minWidth });
        };

        addCol('playerNumber', 'Player #', 'center', 11);
        addCol('fullName', 'Full Name', 'left', 22);
        addCol('mobile', 'Mobile', 'center', 15);
        addCol('dob', 'DOB', 'center', 13);
        addCol('gender', 'Gender', 'center', 11);
        addCol('playerType', 'Role', 'left', 16);
        addCol('category', 'Category', 'center', 14);
        addCol('jerseyName', 'Jersey Name', 'left', 18);
        addCol('jerseyNumber', 'Jersey No.', 'center', 12);
        addCol('jerseySize', 'Jersey Size', 'center', 12);
        customFields.forEach(cf => addCol(`cf_${cf.id}`, cf.label, 'left', 16));
        addCol('status', 'Status', 'center', 13);
        columns.push({ key: 'submittedAt', header: 'Submitted At', align: 'center', minWidth: 18 });

        const rows = activePlayers.map(reg => {
            const row: Record<string, any> = {
                playerNumber: reg.playerNumber ?? '-',
                fullName: reg.fullName || '-',
                mobile: reg.mobile || '-',
                dob: reg.dob || '-',
                gender: reg.gender || '-',
                playerType: reg.playerType || '-',
                category: reg.category || '-',
                jerseyName: reg.jerseyName || '-',
                jerseyNumber: (reg.jerseyNumber !== undefined && reg.jerseyNumber !== '') ? reg.jerseyNumber : '-',
                jerseySize: reg.jerseySize || '-',
                status: reg.status || '-',
                submittedAt: reg.submittedAt ? new Date(reg.submittedAt).toLocaleDateString() : '-',
            };
            customFields.forEach(cf => {
                const v = (reg as any)[cf.id];
                row[`cf_${cf.id}`] = v !== undefined && v !== null && String(v).trim() !== '' ? v : '-';
            });
            return row;
        });

        await downloadStyledRegistrationExcel({
            fileName: `${onlySelected ? 'SELECTED_' : ''}PLAYERS_REGISTRY_${(auction?.title || 'Auction').replace(/\s+/g, '_')}.xlsx`,
            sheetName: 'Player Registry',
            columns,
            rows,
            includeSlNo: true
        });
        showNotification(`Styled Excel exported for ${rows.length} player(s)!`, "success");
    };

    const addSlab = () => {
        if (!newSlab.from || !newSlab.increment) return;
        setSlabs([...slabs, { from: Number(newSlab.from), increment: Number(newSlab.increment) }]);
        setNewSlab({ from: '', increment: '' });
    };

    const removeSlab = (index: number) => {
        setSlabs(slabs.filter((_, i) => i !== index));
    };

    const addCustomField = () => {
        if (!newField.label) return;
        const field: FormField = {
            id: 'custom_' + Date.now(),
            label: newField.label,
            type: newField.type as any,
            required: !!newField.required,
            options: newField.options || []
        };
        setRegConfig({ ...regConfig, customFields: [...(regConfig.customFields || []), field] });
        setNewField({ label: '', type: 'text', required: true, options: [] });
    };

    const removeCustomField = (fid: string) => {
        setRegConfig({ ...regConfig, customFields: regConfig.customFields.filter(f => f.id !== fid) });
    };

    const addOptionToField = () => {
        if (!optionInput.trim()) return;
        setNewField({ ...newField, options: [...(newField.options || []), optionInput.trim()] });
        setOptionInput('');
    };

    const copyRegLink = () => {
        let baseUrl = window.location.origin;
        if (baseUrl.includes('-dev-')) {
            baseUrl = baseUrl.replace('-dev-', '-pre-');
        }
        const url = `${baseUrl}/#/auction/${id}/register`;
        
        const tryCopy = async () => {
            try {
                await navigator.clipboard.writeText(url);
                setCopySuccess(true);
                showNotification("✅ Link copied! Share this with players.", "success");
                setTimeout(() => setCopySuccess(false), 2000);
            } catch (err) {
                console.error("Copy failed:", err);
            }
        };

        if (navigator.share) {
            navigator.share({
                title: `${auction?.title} - Player Registration`,
                text: 'Register now for the upcoming auction!',
                url: url
            }).catch(() => {
                // if share fails or cancelled, try copy
                tryCopy();
            });
        } else {
            tryCopy();
        }
    };

    const handleSaveCode = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!id) return;
        try {
            const codeData = {
                ...editCode,
                code: editCode.code?.toUpperCase(),
                teamCodes: editCode.teamCodes?.map(tc => ({ ...tc, code: tc.code.toUpperCase() })),
                updatedAt: Date.now()
            };
            if (editCode.id) {
                await db.collection('auctions').doc(id).collection('captainCodes').doc(editCode.id).update(codeData);
            } else {
                await db.collection('auctions').doc(id).collection('captainCodes').add({
                    ...codeData,
                    currentUsage: 0,
                    teamUsedCount: 0,
                    createdAt: Date.now()
                });
            }
            setShowCodeModal(false);
            setEditCode({ code: '', assignedTo: '', teamName: '', usageLimit: 1, isActive: true, teamCodes: [], teamMaxPlayers: 11, teamUsedCount: 0 });
        } catch (err: any) { showNotification("Save failed: " + err.message); }
    };

    const handleDeleteCode = async (codeId: string) => {
        setConfirmAction({
            title: "Delete Code",
            message: "Delete this captain code?",
            onConfirm: async () => {
                await db.collection('auctions').doc(id!).collection('captainCodes').doc(codeId).delete();
                setConfirmAction(null);
            }
        });
    };

    const handleResetCodeUsage = async (codeId: string) => {
        setConfirmAction({
            title: "Reset Usage",
            message: "Reset usage for this code?",
            onConfirm: async () => {
                const code = captainCodes.find(c => c.id === codeId);
                const resetTeamCodes = code?.teamCodes?.map(tc => ({ ...tc, isUsed: false, usedBy: undefined })) || [];
                await db.collection('auctions').doc(id!).collection('captainCodes').doc(codeId).update({ 
                    currentUsage: 0, 
                    teamUsedCount: 0,
                    teamCodes: resetTeamCodes
                });
                setConfirmAction(null);
            }
        });
    };

    const handleSaveRegCode = async () => {
        if (!id || !editRegCode?.code) return;
        try {
            const codeData = {
                code: editRegCode.code.toUpperCase().trim(),
                assignedTo: 'General Code',
                usageLimit: Number(editRegCode.usageLimit) || 1,
                isActive: editRegCode.isActive ?? true,
                waiveFee: editRegCode.waiveFee ?? false,
                updatedAt: Date.now()
            };
            if (editRegCode.id) {
                await db.collection('auctions').doc(id).collection('registrationCodes').doc(editRegCode.id).update(codeData);
                showNotification("Registration Code updated successfully!", "success");
            } else {
                const existing = registrationCodes.find(c => c.code === codeData.code);
                if (existing) {
                    showNotification("A code with this name already exists!", "error");
                    return;
                }
                await db.collection('auctions').doc(id).collection('registrationCodes').add({
                    ...codeData,
                    currentUsage: 0,
                    redemptions: [],
                    createdAt: Date.now()
                });
                showNotification("Registration Code created successfully!", "success");
            }
            setShowRegCodeModal(false);
            setEditRegCode({ code: '', assignedTo: 'General Code', usageLimit: 1, isActive: true, waiveFee: false });
        } catch (err: any) { showNotification("Save failed: " + err.message); }
    };

    const handleDeleteRegCode = async (codeId: string) => {
        setConfirmAction({
            title: "Delete Registration Code",
            message: "Are you sure you want to delete this organizer registration code?",
            onConfirm: async () => {
                await db.collection('auctions').doc(id!).collection('registrationCodes').doc(codeId).delete();
                setConfirmAction(null);
                showNotification("Registration Code deleted successfully!", "success");
            }
        });
    };

    const handleResetRegCodeUsage = async (codeId: string) => {
        setConfirmAction({
            title: "Reset Registration Code",
            message: "Are you sure you want to reset usage tracking for this registration code?",
            onConfirm: async () => {
                await db.collection('auctions').doc(id!).collection('registrationCodes').doc(codeId).update({ 
                    currentUsage: 0, 
                    redemptions: []
                });
                setConfirmAction(null);
                showNotification("Registration Code usage wiped!", "success");
            }
        });
    };

    if (loading) return <div className={`min-h-screen flex items-center justify-center ${isDark ? 'bg-zinc-950' : 'bg-gray-50'}`}><Loader2 className={`animate-spin ${isDark ? 'text-accent' : 'text-blue-600'}`}/></div>;

    return (
        <div className={`min-h-screen font-sans pb-20 selection:bg-accent/30 selection:text-accent ${isDark ? 'bg-zinc-950 text-zinc-100' : 'bg-gray-50 text-gray-900'}`}>
            <header className={`border-b sticky top-0 z-30 shadow-sm backdrop-blur-xl ${isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-gray-200'}`}>
                <div className="w-full max-w-7xl 2xl:max-w-[1700px] mx-auto px-3 sm:px-6 lg:px-8 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="flex items-center gap-4">
                        <button onClick={() => navigate('/admin')} className={`transition-colors p-2 rounded-lg ${isDark ? 'text-zinc-400 hover:text-white hover:bg-zinc-800' : 'text-gray-400 hover:text-gray-800 hover:bg-gray-50'}`}><ArrowLeft className="w-5 h-5"/></button>
                        
                        {/* Auction Switcher - In-place dropdown without popups */}
                        <div className="relative">
                            <InPlaceDropdown
                                value={id || ''}
                                onChange={(newId) => {
                                    if (newId) navigate(`/manage/${newId}`);
                                }}
                                options={allAuctions.map(a => ({
                                    value: a.id,
                                    label: a.title?.toUpperCase() || 'UNTITLED AUCTION'
                                }))}
                                isDark={isDark}
                                size="sm"
                                buttonClassName={isDark ? 'bg-zinc-900 border-zinc-800 text-accent focus:border-accent' : 'bg-white border-gray-200 text-blue-600 focus:border-blue-400 shadow-sm'}
                            />
                        </div>
                    </div>
                    <div className="flex flex-col md:flex-row items-center gap-3">
                        {/* Mobile Tab Selector - In-place dropdown without popups */}
                        <div className="md:hidden w-full relative">
                            <InPlaceDropdown
                                value={activeTab}
                                onChange={(newTab) => setActiveTab(newTab as any)}
                                options={[
                                    { value: "SETTINGS", label: "SETTINGS" },
                                    { value: "TEAMS", label: `TEAMS (${teams.length})` },
                                    { value: "PLAYERS", label: `PLAYERS (${players.length})` },
                                    { value: "REQUESTS", label: `REQUESTS (${registrations.length})` },
                                    { value: "CATEGORIES", label: `CATEGORIES (${categories.length})` },
                                    { value: "ROLES", label: `ROLES (${roles.length})` },
                                    { value: "SPONSORS", label: `SPONSORS (${sponsors.length})` },
                                    { value: "REGISTRATION", label: "REG CONFIG" },
                                    { value: "WAITLIST", label: `WAITLIST (${waitlist.length})` },
                                    { value: "CAPTAIN_CODES", label: "CAPTAIN CODES" },
                                    { value: "REG_CODES", label: "REG CODES" },
                                    { value: "RECOLLECTION", label: "RECOLLECTION" },
                                    { value: "EXPORT", label: "EXPORT" },
                                ]}
                                fullWidth
                                isDark={isDark}
                                size="md"
                                buttonClassName={isDark 
                                    ? 'bg-zinc-900 border-zinc-700 text-accent focus:border-accent' 
                                    : 'bg-white border-blue-200 text-blue-700 shadow-sm focus:border-blue-500'}
                            />
                        </div>

                        <div className={`hidden md:flex p-0.5 rounded-xl border overflow-x-auto no-scrollbar ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-gray-100 border-gray-200'}`}>
                            {['SETTINGS', 'TEAMS', 'PLAYERS', 'REQUESTS', 'CATEGORIES', 'ROLES', 'SPONSORS', 'REGISTRATION', 'WAITLIST', 'CAPTAIN_CODES', 'REG_CODES', 'RECOLLECTION', 'EXPORT'].map(tab => (
                                <button key={tab} onClick={() => setActiveTab(tab as any)}
                                    className={`px-4 py-2 text-[10px] font-black uppercase transition-all rounded-lg whitespace-nowrap ${
                                        activeTab === tab 
                                        ? 'btn-golden' 
                                        : (isDark ? 'text-zinc-500 hover:text-zinc-300' : 'text-gray-400 hover:text-gray-600')
                                    }`}>
                                    {tab === 'REGISTRATION' ? 'REG CONFIG' : tab === 'REQUESTS' ? `Requests (${registrations.length})` : tab === 'WAITLIST' ? `Waitlist (${waitlist.length})` : tab === 'CAPTAIN_CODES' ? 'CAPTAIN CODES' : tab === 'REG_CODES' ? 'REG CODES' : tab}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </header>

            <main className="w-full max-w-7xl 2xl:max-w-[1700px] mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-8">
                {activeTab === 'SETTINGS' && (
                    <div className="space-y-8 animate-fade-in">
                        {/* Database Document Optimizer Card */}
                        <div className={`p-6 rounded-[2rem] border transition-all ${
                            docSizeInfo?.isBloated 
                            ? (isDark ? 'bg-amber-950/30 border-amber-800 text-amber-200' : 'bg-amber-50 border-amber-300 text-amber-900') 
                            : (isDark ? 'bg-zinc-900/60 border-zinc-800 text-zinc-300' : 'bg-blue-50/60 border-blue-200 text-blue-900')
                        }`}>
                            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                                <div className="flex items-center gap-4">
                                    <div className={`p-3 rounded-2xl ${
                                        docSizeInfo?.isBloated ? 'bg-amber-500 text-white shadow-lg shadow-amber-500/30' : 'bg-blue-600 text-white shadow-lg shadow-blue-600/20'
                                    }`}>
                                        <Zap className="w-6 h-6" />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <h3 className="font-black uppercase text-sm tracking-tight">Database Document Health</h3>
                                            <span className={`text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-widest ${
                                                docSizeInfo?.isBloated 
                                                ? 'bg-amber-500 text-white' 
                                                : 'bg-green-600 text-white'
                                            }`}>
                                                {docSizeInfo?.isBloated ? 'Oversized Warning' : 'Optimal & Safe'}
                                            </span>
                                        </div>
                                        <p className="text-[10px] opacity-80 mt-0.5">
                                            Current Size: <span className="font-black">{docSizeInfo?.size ? (docSizeInfo.size / 1024).toFixed(1) : '8.5'} KB</span> (Firestore Max Limit: 1,024 KB).
                                            {docSizeInfo?.isBloated ? ' Redundant subcollection arrays detected in document. Purging them prevents write failures.' : ' Subcollections (players, teams, logs) are safely decoupled.'}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleManualRepairDocument}
                                    disabled={isRepairingDoc}
                                    className="px-6 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest bg-blue-600 hover:bg-blue-700 text-white flex items-center gap-2 transition-all shadow-md active:scale-95 disabled:opacity-50 whitespace-nowrap"
                                >
                                    {isRepairingDoc ? <Loader2 className="w-4 h-4 animate-spin"/> : <RefreshCw className="w-4 h-4" />}
                                    {isRepairingDoc ? 'Optimizing...' : '⚡ Optimize & Purge Document'}
                                </button>
                            </div>
                        </div>

                        <div className={`rounded-[2rem] border shadow-sm overflow-hidden ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200'}`}>
                            <div className={`p-8 border-b flex justify-between items-center ${isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-gradient-to-r from-blue-50/50 to-transparent border-gray-100'}`}>
                                <div className="flex items-center gap-4">
                                    <div className={`p-3 rounded-2xl shadow-lg bg-accent text-primary shadow-accent/20`}><Settings className="w-6 h-6"/></div>
                                    <div>
                                        <h2 className={`text-2xl font-black uppercase tracking-tight ${isDark ? 'text-white' : 'text-gray-800'}`}>Auction Identity</h2>
                                        <p className={`text-[10px] font-bold uppercase tracking-widest mt-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Configure core tournament logic</p>
                                    </div>
                                </div>
                                <button onClick={handleSaveSettings} className="btn-golden py-3 px-8 rounded-xl">
                                    <Save className="w-4 h-4"/> Sync Identity
                                </button>
                            </div>

                            <div className="p-8 grid grid-cols-1 md:grid-cols-3 gap-8">
                                <div className="md:col-span-1 space-y-6">
                                    <div>
                                        <label className={`block text-[10px] font-black uppercase tracking-widest mb-3 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Tournament Logo</label>
                                        <div onClick={() => logoInputRef.current?.click()} className={`w-full aspect-square border-2 border-dashed rounded-3xl flex flex-col items-center justify-center cursor-pointer transition-all overflow-hidden relative group ${isDark ? 'bg-zinc-950 border-zinc-800 hover:bg-zinc-900 hover:border-accent/50' : 'bg-gray-50 border-gray-200 hover:bg-white hover:border-blue-400'}`}>
                                            {settingsForm.logoUrl ? (
                                                <MediaImage src={settingsForm.logoUrl} className="w-full h-full object-contain p-4" referrerPolicy="no-referrer" />
                                            ) : (
                                                <div className="text-center">
                                                    <ImageIcon className={`w-8 h-8 mx-auto mb-2 ${isDark ? 'text-zinc-700' : 'text-gray-300'}`} />
                                                    <p className={`text-[9px] font-black uppercase ${isDark ? 'text-zinc-600' : 'text-gray-400'}`}>Select Source</p>
                                                </div>
                                            )}
                                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                                <Upload className="text-white w-6 h-6" />
                                            </div>
                                            <input ref={logoInputRef} type="file" className="hidden" accept="image/*" onChange={(e) => handleFileUpload(e, 'LOGO')} />
                                        </div>
                                    </div>
                                </div>

                                <div className="md:col-span-2 space-y-6">
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Event Name (Short)</label>
                                            <input type="text" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={settingsForm.title} onChange={e => setSettingsForm({...settingsForm, title: e.target.value})} />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Full Tournament Name (Optional)</label>
                                            <input type="text" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={settingsForm.fullTournamentName || ''} onChange={e => setSettingsForm({...settingsForm, fullTournamentName: e.target.value})} placeholder="e.g. Bangalore Bigbash League" />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Season Number</label>
                                            <input type="text" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={settingsForm.season || ''} onChange={e => setSettingsForm({...settingsForm, season: e.target.value})} placeholder="e.g. 4" />
                                        </div>
                                        <div>
                                            <div className="flex justify-between items-center mb-2 ml-1">
                                                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest">Event Date</label>
                                                <label className="flex items-center gap-2 cursor-pointer group">
                                                    <input 
                                                        type="checkbox" 
                                                        className="w-3 h-3 rounded border-gray-300 text-blue-600 focus:ring-blue-500" 
                                                        checked={settingsForm.dateTBD}
                                                        onChange={e => setSettingsForm({...settingsForm, dateTBD: e.target.checked})}
                                                    />
                                                    <span className="text-[9px] font-bold text-gray-400 uppercase group-hover:text-blue-500 transition-colors">Date not decided yet</span>
                                                </label>
                                            </div>
                                            <input 
                                                type="date" 
                                                className={`w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all ${settingsForm.dateTBD ? 'opacity-50 grayscale cursor-not-allowed' : ''}`} 
                                                value={settingsForm.date} 
                                                onChange={e => setSettingsForm({...settingsForm, date: e.target.value})} 
                                                disabled={settingsForm.dateTBD}
                                                required={!settingsForm.dateTBD}
                                            />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Tournament Matches Dates</label>
                                            <input type="text" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={settingsForm.matchesDate} onChange={e => setSettingsForm({...settingsForm, matchesDate: e.target.value})} placeholder="e.g. 10th - 15th April" />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Select Sport</label>
                                            <div className="relative">
                                                <InPlaceDropdown
                                                    value={settingsForm.sport || 'CRICKET'}
                                                    onChange={val => setSettingsForm({...settingsForm, sport: val})}
                                                    options={['CRICKET', 'FOOTBALL', 'KABADDI', 'BADMINTON', 'VOLLEYBALL', 'BASKETBALL', 'TENNIS', 'TABLE TENNIS', 'OTHER']}
                                                    fullWidth
                                                    isDark={isDark}
                                                    size="md"
                                                    buttonClassName="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400"
                                                />
                                            </div>
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Tournament Venue</label>
                                            <input type="text" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={settingsForm.venue || ''} onChange={e => setSettingsForm({...settingsForm, venue: e.target.value})} placeholder="e.g. Chinnaswamy Stadium" />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Total Teams</label>
                                            <input type="number" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={settingsForm.totalTeams} onChange={e => setSettingsForm({...settingsForm, totalTeams: Number(e.target.value)})} />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Squad Size (Max)</label>
                                            <input type="number" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={settingsForm.playersPerTeam} onChange={e => setSettingsForm({...settingsForm, playersPerTeam: Number(e.target.value)})} />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Event Venue</label>
                                            <input type="text" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={settingsForm.eventVenue || ''} onChange={e => setSettingsForm({...settingsForm, eventVenue: e.target.value})} placeholder="Stadium, City" />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Purse Budget (₹)</label>
                                            <input type="number" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={settingsForm.purseValue} onChange={e => setSettingsForm({...settingsForm, purseValue: Number(e.target.value)})} />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Standard Min Bid (₹)</label>
                                            <input type="number" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={settingsForm.bidIncrement} onChange={e => setSettingsForm({...settingsForm, bidIncrement: Number(e.target.value)})} />
                                        </div>
                                        <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-gray-100">
                                            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-2xl border border-gray-100">
                                                <div>
                                                    <p className="text-[10px] font-black text-gray-800 uppercase tracking-widest">Unlimited Purse</p>
                                                    <p className="text-[9px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">Disable all budget restrictions</p>
                                                </div>
                                                <button 
                                                    onClick={() => setSettingsForm({...settingsForm, unlimitedPurse: !settingsForm.unlimitedPurse})}
                                                    className={`w-12 h-6 rounded-full transition-all relative ${settingsForm.unlimitedPurse ? 'bg-blue-600' : 'bg-gray-200'}`}
                                                >
                                                    <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${settingsForm.unlimitedPurse ? 'left-7' : 'left-1'}`} />
                                                </button>
                                            </div>
                                            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-2xl border border-gray-100">
                                                <div>
                                                    <p className="text-[10px] font-black text-gray-800 uppercase tracking-widest">Auto Reserve Funds</p>
                                                    <p className="text-[9px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">Reserve funds for remaining squad</p>
                                                </div>
                                                <button 
                                                    onClick={() => setSettingsForm({...settingsForm, autoReserveFunds: !settingsForm.autoReserveFunds})}
                                                    className={`w-12 h-6 rounded-full transition-all relative ${settingsForm.autoReserveFunds ? 'bg-blue-600' : 'bg-gray-200'}`}
                                                >
                                                    <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${settingsForm.autoReserveFunds ? 'left-7' : 'left-1'}`} />
                                                </button>
                                            </div>
                                        </div>

                                        {/* Auction Format / Execution Method */}
                                        <div className="sm:col-span-2 p-5 bg-gradient-to-r from-blue-50/60 via-indigo-50/40 to-slate-50 rounded-2xl border-2 border-blue-200">
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
                                                <div>
                                                    <p className="text-xs font-black text-gray-800 uppercase tracking-wider">
                                                        Auction Format / Execution Mode
                                                    </p>
                                                    <p className="text-[10px] text-gray-500 font-medium">
                                                        Choose between traditional live bidding or the category turn draft board
                                                    </p>
                                                </div>
                                                <span className="px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider bg-blue-600 text-white w-fit">
                                                    {settingsForm.auctionType === 'DRAFT_BOARD' ? '📋 Category Draft Board' : '🔨 Live Bidding'}
                                                </span>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                                                <button
                                                    type="button"
                                                    onClick={() => handleSwitchAuctionType('BIDDING')}
                                                    className={`p-3.5 rounded-xl text-left border-2 transition-all ${
                                                        settingsForm.auctionType !== 'DRAFT_BOARD'
                                                            ? 'bg-white border-blue-600 shadow-md ring-2 ring-blue-500/20'
                                                            : 'bg-white/70 border-gray-200 hover:border-gray-300'
                                                    }`}
                                                >
                                                    <div className="flex items-center gap-2 mb-1">
                                                        <span className="text-base">🔨</span>
                                                        <span className="text-xs font-black uppercase text-gray-800">
                                                            Live Bidding Auction
                                                        </span>
                                                    </div>
                                                    <p className="text-[10px] text-gray-500 font-medium">
                                                        Traditional paddle bidding with countdown timer, increments, and hammer.
                                                    </p>
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={() => handleSwitchAuctionType('DRAFT_BOARD')}
                                                    className={`p-3.5 rounded-xl text-left border-2 transition-all ${
                                                        settingsForm.auctionType === 'DRAFT_BOARD'
                                                            ? 'bg-white border-blue-600 shadow-md ring-2 ring-blue-500/20'
                                                            : 'bg-white/70 border-gray-200 hover:border-gray-300'
                                                    }`}
                                                >
                                                    <div className="flex items-center gap-2 mb-1">
                                                        <span className="text-base">📋</span>
                                                        <span className="text-xs font-black uppercase text-gray-800">
                                                            Category Draft Board
                                                        </span>
                                                    </div>
                                                    <p className="text-[10px] text-gray-500 font-medium">
                                                        Category-wise rows and columns. Captains pick one-by-one with round timer and live SOLD stamps.
                                                    </p>
                                                </button>
                                            </div>

                                            <div className="mt-3 pt-3 border-t border-blue-200/50 flex flex-wrap items-center justify-between gap-2">
                                                <p className="text-[10px] font-bold text-gray-500">
                                                    Format updates immediately for all users in real-time.
                                                </p>
                                                <button
                                                    type="button"
                                                    onClick={() => window.open(`${window.location.origin}/#/auction/${id}`, '_blank')}
                                                    className="px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider bg-blue-600 hover:bg-blue-700 text-white shadow-md active:scale-95 transition-all flex items-center gap-1.5"
                                                >
                                                    <ExternalLink className="w-3.5 h-3.5" />
                                                    Open {settingsForm.auctionType === 'DRAFT_BOARD' ? 'Category Draft Board' : 'Live Bidding'} Now
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="bg-gray-50 p-6 rounded-3xl border border-gray-100">
                                        <div className="flex justify-between items-center mb-4">
                                            <label className="text-[10px] font-black text-blue-500 uppercase tracking-widest">Global Bidding Slabs</label>
                                            <div className="flex gap-2">
                                                <input placeholder="From ₹" type="number" className="w-24 bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-[10px] font-bold outline-none" value={newSlab.from} onChange={e => setNewSlab({...newSlab, from: e.target.value})} />
                                                <input placeholder="+ ₹" type="number" className="w-20 bg-white border border-gray-200 rounded-lg px-2 py-1.5 text-[10px] font-bold outline-none" value={newSlab.increment} onChange={e => setNewSlab({...newSlab, increment: e.target.value})} />
                                                <button onClick={addSlab} className="bg-blue-600 text-white p-1.5 rounded-lg hover:bg-blue-700 transition-colors"><Plus className="w-4 h-4"/></button>
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                            {slabs.map((slab, i) => (
                                                <div key={i} className="bg-white px-4 py-2.5 rounded-xl border border-gray-200 flex justify-between items-center shadow-sm">
                                                    <span className="text-[10px] font-black text-gray-600 uppercase">Above {slab.from} : +{slab.increment}</span>
                                                    <button onClick={() => removeSlab(i)} className="text-red-400 hover:text-red-600 transition-colors"><Trash2 className="w-3.5 h-3.5"/></button>
                                                </div>
                                            ))}
                                            {slabs.length === 0 && <p className="text-[9px] text-gray-400 font-bold uppercase tracking-widest italic py-2">No custom slabs established</p>}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {activeTab === 'TEAMS' && (
                    !teamsLoaded ? (
                        <TabLoader message="Loading Franchise Teams from database..." isDark={isDark} />
                    ) : (
                        <div className="space-y-6 animate-fade-in">
                            {/* Plan Message Banner */}
                            {(!auction?.isPaid && userProfile?.role !== UserRole.SUPER_ADMIN && teams.length > 2) ? (
                                <div className={`p-4 rounded-2xl border-2 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-pulse ${
                                    isDark ? 'bg-red-950/40 border-red-500/50 text-red-200' : 'bg-red-50 border-red-300 text-red-900'
                                }`}>
                                    <div className="flex items-center gap-3">
                                        <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
                                        <div>
                                            <p className="font-black text-xs uppercase tracking-wider text-red-500">
                                                The auction cannot be started until a plan is purchased
                                            </p>
                                            <p className={`text-[10px] font-bold mt-0.5 ${isDark ? 'text-red-300/80' : 'text-red-700'}`}>
                                                Free plan allows up to 2 teams only. You currently have {teams.length} teams.
                                            </p>
                                        </div>
                                    </div>
                                    <button
                                        onClick={() => navigate(`/admin?upgrade=${id}`)}
                                        className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 shadow-lg active:scale-95 whitespace-nowrap"
                                    >
                                        <CreditCard className="w-3.5 h-3.5" /> Purchase Plan
                                    </button>
                                </div>
                            ) : (auction?.isPaid || userProfile?.role === UserRole.SUPER_ADMIN) ? (
                                <div className={`p-3 rounded-2xl border flex items-center justify-between gap-3 ${
                                    isDark ? 'bg-emerald-950/20 border-emerald-500/30 text-emerald-400' : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                }`}>
                                    <div className="flex items-center gap-2">
                                        <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                                        <span className="text-[10px] font-black uppercase tracking-wider">
                                            Current Plan: {auction?.planId ? auction.planId.replace(/_/g, ' ').toUpperCase() : 'Active Paid Plan'} • All Limits Removed
                                        </span>
                                    </div>
                                    <span className="text-[8px] font-black bg-emerald-500/20 px-2.5 py-0.5 rounded-full text-emerald-400 uppercase tracking-widest">
                                        ACTIVE
                                    </span>
                                </div>
                            ) : null}

                            <div className="flex justify-between items-center mb-4">
                                <div>
                                    <h2 className={`text-xl font-black uppercase tracking-tighter ${isDark ? 'text-white' : 'text-gray-800'}`}>Franchise Registry ({teams.length})</h2>
                                    {!auction?.isPaid && userProfile?.role !== UserRole.SUPER_ADMIN && (
                                        <p className="text-[10px] font-bold text-amber-500 uppercase tracking-widest mt-0.5">
                                            Free Plan: Limited to 2 teams for free ({teams.length}/2 created)
                                        </p>
                                    )}
                                </div>
                                <div className="flex gap-2">
                                    <label className={`border px-4 py-2 rounded-xl text-[10px] font-black uppercase cursor-pointer transition-all flex items-center gap-2 shadow-sm ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                                        <FileUp className="w-4 h-4"/> Import XLSX
                                        <input type="file" className="hidden" accept=".xlsx, .xls" onChange={(e) => {
                                            if (!auction?.isPaid && userProfile?.role !== UserRole.SUPER_ADMIN && teams.length >= 2) {
                                                showNotification("Free plan is limited to only 2 teams. Please purchase a plan to import more teams.", "error");
                                                return;
                                            }
                                            handleExcelImport(e, 'TEAM');
                                        }}/>
                                    </label>
                                    <button 
                                        onClick={() => { 
                                            if (!auction?.isPaid && userProfile?.role !== UserRole.SUPER_ADMIN && teams.length >= 2) {
                                                showNotification("Free plan is limited to only 2 teams. Please purchase a plan to add more teams.", "error");
                                                return;
                                            }
                                            setModalType('TEAM'); 
                                            setEditItem({ name: '', owner: '', ownerName: '', ownerPhone: '', isOwnerCaptain: true, budget: settingsForm.purseValue }); 
                                            setShowModal(true); 
                                        }} 
                                        className={`px-6 py-2 rounded-xl text-[10px] font-black uppercase flex items-center gap-2 border shadow-sm transition-all ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                                    >
                                        <Plus className="w-4 h-4"/> Add Team
                                    </button>
                                </div>
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                {teams.map(team => (
                                    <div key={team.id} className={`p-5 rounded-[1.5rem] border shadow-sm flex items-center justify-between group transition-all ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200'}`}>
                                        <div className="flex items-center gap-4">
                                            <div className={`w-12 h-12 rounded-xl flex items-center justify-center overflow-hidden border p-1 ${isDark ? 'bg-zinc-950 border-zinc-800' : 'bg-gray-50 border-gray-100'}`}>
                                                {team.logoUrl ? <MediaImage src={team.logoUrl} className="w-full h-full object-contain" referrerPolicy="no-referrer" /> : <Users className={`w-6 h-6 ${isDark ? 'text-zinc-700' : 'text-gray-300'}`}/>}
                                            </div>
                                            <div>
                                                <p className={`font-black uppercase text-sm leading-none ${isDark ? 'text-white' : 'text-gray-800'}`}>{team.name}</p>
                                                <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                                                    <p className={`text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-400' : 'text-gray-600'}`}>
                                                        Owner: <span className={isDark ? 'text-zinc-100 font-bold' : 'text-gray-900 font-bold'}>{team.owner || team.ownerName || 'No Owner'}</span>
                                                    </p>
                                                    {(team.owner || team.ownerName) && team.isOwnerCaptain !== false && (
                                                        <span className="bg-amber-500/15 text-amber-500 dark:text-amber-400 border border-amber-500/30 text-[8px] font-black uppercase px-1.5 py-0.5 rounded tracking-wider flex items-center gap-1">
                                                            <Crown className="w-2.5 h-2.5" /> Captain (C)
                                                        </span>
                                                    )}
                                                </div>
                                                {team.isOwnerCaptain === false && team.captainName && (
                                                    <div className="flex items-center gap-1.5 mt-1">
                                                        <span className="bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[8px] font-black uppercase px-1.5 py-0.5 rounded tracking-wider flex items-center gap-1">
                                                            <Crown className="w-2.5 h-2.5 text-amber-400" /> Captain: {team.captainName} (C)
                                                        </span>
                                                    </div>
                                                )}
                                                {team.ownerPhone && (
                                                    <p className={`text-[9px] font-mono mt-0.5 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                                                        Tel: {team.ownerPhone}
                                                    </p>
                                                )}
                                                <div className="flex items-center gap-2 mt-2">
                                                    <p className={`text-[10px] font-bold uppercase ${isDark ? 'text-accent' : 'text-blue-600'}`}>₹{team.budget}</p>
                                                    <div className={`w-1 h-1 rounded-full ${isDark ? 'bg-zinc-800' : 'bg-gray-300'}`}></div>
                                                    <p className={`text-[10px] font-black uppercase ${isDark ? 'text-accent' : 'text-blue-600'}`}>{team.teamCode || 'NO ID'}</p>
                                                </div>
                                                {team.password && (
                                                    <p className={`text-[9px] font-black uppercase mt-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Pass: {team.password}</p>
                                                )}
                                            </div>
                                        </div>
                                        <div className="flex gap-2 items-center">
                                            <button onClick={() => { setModalType('TEAM'); setEditItem(team); setPreviewImage(team.logoUrl); setShowModal(true); }} className={`p-3 rounded-xl transition-all shadow-sm ${isDark ? 'bg-zinc-800 text-amber-500 hover:bg-zinc-700' : 'bg-gray-50 text-blue-600 hover:bg-white border border-gray-100 hover:shadow-md'}`}><Edit className="w-4 h-4"/></button>
                                            <button onClick={() => handleDelete('TEAM', String(team.id))} className={`p-3 rounded-xl transition-all shadow-sm ${isDark ? 'bg-red-900/10 text-red-500 hover:bg-red-500 hover:text-white' : 'bg-red-50 text-red-500 hover:bg-red-500 hover:text-white border border-red-100'}`}><Trash2 className="w-4 h-4"/></button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )
                )}

                {activeTab === 'PLAYERS' && (
                    !playersLoaded ? (
                        <TabLoader message="Loading Registered Players from database..." isDark={isDark} />
                    ) : (
                        <div className="space-y-6 animate-fade-in">
                        {/* Export Hub Section - Moved from Requests to Players for Source of Truth Edits */}
                        <div className={`${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-100 shadow-sm'} p-8 rounded-[3rem] border space-y-8`}>
                            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
                                <div>
                                    <div className="flex items-center gap-3">
                                        <h2 className={`text-2xl font-black uppercase tracking-tighter ${isDark ? 'text-white' : 'text-gray-800'}`}>Export Hub</h2>
                                        {selectedPlayerIds.length > 0 && (
                                            <span className="bg-blue-600/10 text-blue-600 dark:text-blue-400 border border-blue-500/20 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5">
                                                <CheckSquare className="w-3 h-3" /> {selectedPlayerIds.length} Selected
                                            </span>
                                        )}
                                    </div>
                                    <p className={`text-[10px] font-bold uppercase tracking-widest mt-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                                        Download finalized player cards & registry {selectedPlayerIds.length > 0 ? `(${selectedPlayerIds.length} players selected for targeted PDF extraction)` : `(${players.length} players in pool)`}
                                    </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2.5">
                                    <button 
                                        onClick={() => exportRegistrationsToCSV(false)} 
                                        className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-3 rounded-2xl text-[10px] font-black uppercase flex items-center gap-2 transition-all shadow-lg shadow-emerald-600/20 active:scale-95"
                                        title="Export styled Excel (SL No., Bold Yellow Headers, All Borders)"
                                    >
                                        <FileSpreadsheet className="w-4 h-4"/> Excel (All)
                                    </button>
                                    {selectedPlayerIds.length > 0 && (
                                        <button 
                                            onClick={() => exportRegistrationsToCSV(true)} 
                                            className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 px-5 py-3 rounded-2xl text-[10px] font-black uppercase flex items-center gap-2 transition-all active:scale-95"
                                            title="Export selected players to styled Excel"
                                        >
                                            <FileSpreadsheet className="w-4 h-4"/> Excel ({selectedPlayerIds.length})
                                        </button>
                                    )}
                                    {isGeneratingPDF && (
                                        <button 
                                            onClick={() => isPdfCancelled.current = true}
                                            className="bg-red-50 text-red-500 border border-red-100 px-4 py-3 rounded-2xl text-[10px] font-black uppercase flex items-center gap-2 hover:bg-red-500 hover:text-white transition-all active:scale-95 animate-pulse"
                                        >
                                            <X className="w-4 h-4"/> Cancel
                                        </button>
                                    )}
                                    {selectedPlayerIds.length > 0 ? (
                                        <div className="flex items-center gap-2">
                                            <button 
                                                onClick={() => generatePDF(true)}
                                                disabled={isGeneratingPDF}
                                                className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-3 rounded-2xl text-[10px] font-black uppercase flex items-center gap-2 transition-all shadow-lg shadow-emerald-600/20 active:scale-95 disabled:opacity-50"
                                                title={`Export PDF containing only the ${selectedPlayerIds.length} selected players`}
                                            >
                                                {isGeneratingPDF ? <Loader2 className="w-4 h-4 animate-spin"/> : <FileDown className="w-4 h-4"/>}
                                                {isGeneratingPDF ? `Generating ${pdfProgress}%` : `Extract PDF (${selectedPlayerIds.length} Selected)`}
                                            </button>
                                            <button 
                                                onClick={() => generatePDF(false)}
                                                disabled={isGeneratingPDF}
                                                className="bg-zinc-800 hover:bg-zinc-700 text-white border border-zinc-700 px-4 py-3 rounded-2xl text-[10px] font-black uppercase flex items-center gap-2 transition-all active:scale-95 disabled:opacity-50"
                                                title="Export PDF for all players in the pool"
                                            >
                                                <FileDown className="w-4 h-4"/> All ({players.length})
                                            </button>
                                        </div>
                                    ) : (
                                        <button 
                                            onClick={() => generatePDF(false)}
                                            disabled={isGeneratingPDF}
                                            className="bg-blue-600 text-white px-6 py-3 rounded-2xl text-[10px] font-black uppercase flex items-center gap-2 hover:bg-blue-700 transition-all shadow-lg shadow-blue-600/20 active:scale-95 disabled:opacity-50"
                                        >
                                            {isGeneratingPDF ? <Loader2 className="w-4 h-4 animate-spin"/> : <FileDown className="w-4 h-4"/>}
                                            {isGeneratingPDF ? `Generating ${pdfProgress}%` : 'Generate PDF Registry'}
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div className={`grid grid-cols-1 lg:grid-cols-3 gap-8 pt-6 border-t ${isDark ? 'border-zinc-800' : 'border-gray-50'}`}>
                                {/* Theme Selection */}
                                <div className="space-y-4">
                                    <label className={`block text-[10px] font-black uppercase tracking-widest flex items-center gap-2 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                                        <Palette className="w-3 h-3 text-blue-500"/> Document Theme
                                    </label>
                                    <div className="grid grid-cols-2 gap-2">
                                        {[
                                            { id: 'NORMAL', label: 'Standard White', desc: 'Clean & Professional' },
                                            { id: 'ADVAYA', label: 'Premium Dark', desc: 'Gold & Black Warrior' }
                                        ].map(theme => (
                                            <button 
                                                key={theme.id}
                                                onClick={() => setPdfTheme(theme.id as any)}
                                                className={`p-3 rounded-xl border-2 text-left transition-all relative overflow-hidden group ${pdfTheme === theme.id ? 'border-blue-600 bg-blue-50/50 shadow-lg shadow-blue-600/10' : isDark ? 'border-zinc-800 bg-zinc-800/50 hover:border-zinc-700' : 'border-gray-100 bg-gray-50/50 hover:border-blue-200'}`}
                                            >
                                                <div className="relative z-10">
                                                    <p className={`text-[10px] font-black uppercase tracking-widest ${pdfTheme === theme.id ? 'text-blue-600' : isDark ? 'text-zinc-200' : 'text-gray-700'}`}>{theme.label}</p>
                                                    <p className={`text-[8px] font-bold uppercase tracking-widest mt-0.5 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>{theme.desc}</p>
                                                </div>
                                                {pdfTheme === theme.id && (
                                                    <div className="absolute top-2 right-2">
                                                        <div className="w-4 h-4 bg-blue-600 rounded-full flex items-center justify-center">
                                                            <CheckCircle className="w-2.5 h-2.5 text-white" />
                                                        </div>
                                                    </div>
                                                )}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Players Per Page */}
                                <div className="space-y-4">
                                    <label className={`block text-[10px] font-black uppercase tracking-widest flex items-center gap-2 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                                        <LayoutList className="w-3 h-3 text-blue-500"/> Players Per Page
                                    </label>
                                    <div className="grid grid-cols-3 gap-2">
                                        {[1, 2, 4, 6, 9, 'LIST'].map(num => (
                                            <button 
                                                key={num}
                                                onClick={() => setPlayersPerPage(num as any)}
                                                className={`py-3 rounded-xl border-2 text-center transition-all ${playersPerPage === num ? 'border-blue-600 bg-blue-600 text-white shadow-lg shadow-blue-600/20' : isDark ? 'border-zinc-800 bg-zinc-800 text-zinc-500 hover:border-zinc-700' : 'border-gray-100 bg-gray-50 text-gray-400 hover:border-blue-200'}`}
                                            >
                                                <p className="text-[10px] font-black uppercase tracking-widest">
                                                    {num === 'LIST' ? 'List' : num}
                                                </p>
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Field Selection */}
                                <div className="space-y-4">
                                    <div className="flex justify-between items-center">
                                        <label className={`block text-[10px] font-black uppercase tracking-widest flex items-center gap-2 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>
                                            <Hash className="w-3 h-3 text-blue-500"/> Player Numbering
                                        </label>
                                        <div className="flex items-center gap-4">
                                            <label className="flex items-center gap-2 cursor-pointer group">
                                                <div className="relative">
                                                    <input 
                                                        type="checkbox" 
                                                        className="sr-only" 
                                                        checked={autoAssignFromBoard}
                                                        onChange={(e) => setAutoAssignFromBoard(e.target.checked)}
                                                    />
                                                    <div className={`w-8 h-4 rounded-full transition-all ${autoAssignFromBoard ? 'bg-blue-600' : isDark ? 'bg-zinc-800' : 'bg-gray-200'}`} />
                                                    <div className={`absolute top-0.5 left-0.5 w-3 h-3 bg-white rounded-full transition-all ${autoAssignFromBoard ? 'translate-x-4' : ''}`} />
                                                </div>
                                                <span className={`text-[9px] font-black uppercase tracking-widest transition-colors ${isDark ? 'text-zinc-500 group-hover:text-blue-500' : 'text-gray-500 group-hover:text-blue-600'}`}>Assign from Board</span>
                                            </label>
                                            <button 
                                                onClick={autoAssignPlayerNumbers}
                                                className={`text-[9px] font-black uppercase tracking-widest hover:underline flex items-center gap-1.5 ${isDark ? 'text-blue-400' : 'text-blue-600'}`}
                                            >
                                                <ListChecks className="w-3 h-3" /> Auto-Assign
                                            </button>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <label className={`flex items-center gap-2 cursor-pointer group px-3 py-2 rounded-xl border transition-all ${isDark ? 'bg-zinc-800 border-zinc-700 hover:border-blue-500' : 'bg-gray-50 border-gray-100 hover:border-blue-200'}`}>
                                            <div className="relative">
                                                <input 
                                                    type="checkbox" 
                                                    className="sr-only" 
                                                    checked={exportCategorizedPDF}
                                                    onChange={(e) => setExportCategorizedPDF(e.target.checked)}
                                                />
                                                <div className={`w-8 h-4 rounded-full transition-all ${exportCategorizedPDF ? 'bg-blue-600' : isDark ? 'bg-zinc-700' : 'bg-gray-200'}`} />
                                                <div className={`absolute top-0.5 left-0.5 w-3 h-3 bg-white rounded-full transition-all ${exportCategorizedPDF ? 'translate-x-4' : ''}`} />
                                            </div>
                                            <span className={`text-[9px] font-black uppercase tracking-widest transition-colors ${isDark ? 'text-zinc-500 group-hover:text-blue-500' : 'text-gray-500 group-hover:text-blue-600'}`}>Group by Category</span>
                                        </label>
                                        <div className={`h-4 w-[1px] mx-1 ${isDark ? 'bg-zinc-800' : 'bg-gray-200'}`}></div>
                                        {[
                                            { id: 'playerNumber', label: 'Player #' },
                                            { id: 'fullName', label: 'Full Name' },
                                            { id: 'mobile', label: 'Mobile' },
                                            { id: 'dob', label: 'DOB' },
                                            { id: 'gender', label: 'Gender' },
                                            { id: 'playerType', label: 'Role' },
                                            { id: 'status', label: 'Status' },
                                            { id: 'profilePic', label: 'Photo' },
                                            { id: 'jerseyName', label: 'Jersey Name' },
                                            { id: 'jerseyNumber', label: 'Jersey Number' },
                                            { id: 'jerseySize', label: 'Jersey Size' },
                                            ...regConfig.customFields.map(f => ({ id: `cf_${f.id}`, label: f.label }))
                                        ].map(field => (
                                            <button 
                                                key={field.id}
                                                onClick={() => {
                                                    if (selectedFields.includes(field.id)) {
                                                        setSelectedFields(selectedFields.filter(f => f !== field.id));
                                                    } else {
                                                        setSelectedFields([...selectedFields, field.id]);
                                                    }
                                                }}
                                                className={`px-3 py-2 rounded-xl text-[9px] font-black uppercase tracking-widest border transition-all flex items-center gap-2 ${selectedFields.includes(field.id) ? 'bg-blue-600 border-blue-600 text-white shadow-md shadow-blue-600/10' : isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-500 hover:border-blue-500' : 'bg-gray-50 border-gray-100 text-gray-400 hover:border-blue-200'}`}
                                            >
                                                {field.label}
                                                {selectedFields.includes(field.id) ? <Check className="w-2 h-2"/> : <Plus className="w-2 h-2 opacity-30"/>}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-4">
                            <div className="flex flex-col md:flex-row items-start md:items-center gap-4 w-full md:w-auto flex-1">
                                <h2 className={`text-xl font-black uppercase tracking-tighter whitespace-nowrap ${isDark ? 'text-white' : 'text-gray-800'}`}>Player Pool ({players.length})</h2>
                                <div className="relative w-full md:max-w-xs group">
                                    <div className={`absolute inset-0 bg-gradient-to-r from-accent/20 to-blue-500/20 rounded-xl blur-sm opacity-0 group-focus-within:opacity-100 transition-opacity`}></div>
                                    <div className="relative">
                                        <Search className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}/>
                                        <input 
                                            type="text" 
                                            placeholder="Search by Name, Phone, Jersey, Category, or Role..." 
                                            className={`w-full pl-10 pr-4 py-2.5 rounded-xl text-[10px] font-black uppercase outline-none transition-all border ${
                                                isDark 
                                                ? 'bg-zinc-950 border-zinc-800 text-white focus:border-accent' 
                                                : 'bg-white border-gray-200 text-gray-800 focus:border-blue-500'
                                            }`}
                                            value={playerSearchQuery}
                                            onChange={(e) => setPlayerSearchQuery(e.target.value)}
                                        />
                                        {playerSearchQuery && (
                                            <button 
                                                onClick={() => setPlayerSearchQuery('')}
                                                className={`absolute right-3 top-1/2 -translate-y-1/2 p-0.5 rounded-full hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors`}
                                            >
                                                <X className={`w-3 h-3 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                                {registrations.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => syncPlayersFromRegistrations(true)}
                                        disabled={isSyncingPlayers}
                                        className={`border px-4 py-2 rounded-xl text-[10px] font-black uppercase flex items-center gap-2 transition-all shadow-sm disabled:opacity-50 ${isDark ? 'bg-blue-950/40 border-blue-700 text-blue-300 hover:bg-blue-900/50' : 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'}`}
                                        title="Link phone numbers from registrations and auto-fill missing jersey & custom fields"
                                    >
                                        <RefreshCw className={`w-4 h-4 ${isSyncingPlayers ? 'animate-spin' : ''}`} />
                                        {isSyncingPlayers ? 'Syncing...' : 'Sync Phone & Reg'}
                                    </button>
                                )}
                                <button onClick={() => exportPlayersToCSV(false)} className={`border px-4 py-2 rounded-xl text-[10px] font-black uppercase flex items-center gap-2 transition-all shadow-sm ${isDark ? 'bg-emerald-950/40 border-emerald-700 text-emerald-300 hover:bg-emerald-900/50' : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'}`}>
                                    <FileSpreadsheet className="w-4 h-4"/> Export Excel
                                </button>
                                <label className={`border px-4 py-2 rounded-xl text-[10px] font-black uppercase cursor-pointer transition-all flex items-center gap-2 shadow-sm ${isDark ? 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:bg-zinc-800' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                                    <FileUp className="w-4 h-4"/> Import XLSX
                                    <input type="file" className="hidden" accept=".xlsx, .xls" onChange={(e) => handleExcelImport(e, 'PLAYER')}/>
                                </label>
                                <button 
                                    onClick={() => { setModalType('PLAYER'); setEditItem({ name: '', category: 'Standard', role: 'All Rounder', basePrice: settingsForm.basePrice, nationality: 'India' }); setShowModal(true); }} 
                                    className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase flex items-center gap-2 border shadow-sm transition-all ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                                    title="Quick add with basic fields"
                                >
                                    <Plus className="w-4 h-4"/> Quick Add
                                </button>
                                <button 
                                    onClick={() => navigate(`/auction/${id}/register?mode=admin`)} 
                                    className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2 rounded-xl text-[10px] font-black uppercase flex items-center gap-2 shadow-md shadow-blue-500/20 transition-all hover:scale-105 active:scale-95"
                                    title="Open full registration form with all custom fields, jersey info & documents (payment bypassed for admin)"
                                >
                                    <UserPlus className="w-4 h-4"/> Full Registration Form
                                </button>
                            </div>
                        </div>

                        {/* Selected Players Action Banner */}
                        {selectedPlayerIds.length > 0 && (
                            <div className={`p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 animate-fade-in mb-4 ${
                                isDark ? 'bg-blue-950/40 border-blue-800 text-blue-200' : 'bg-blue-50 border-blue-200 text-blue-900'
                            }`}>
                                <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black text-xs shadow-md shadow-blue-600/30">
                                        {selectedPlayerIds.length}
                                    </div>
                                    <div>
                                        <p className="text-xs font-black uppercase tracking-tight">
                                            {selectedPlayerIds.length} of {players.length} Players Selected
                                        </p>
                                        <p className="text-[10px] opacity-75">
                                            Generate custom player cards, PDF, or styled Excel for only these selected players
                                        </p>
                                    </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => generatePDF(true)}
                                        disabled={isGeneratingPDF}
                                        className="px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider bg-emerald-600 hover:bg-emerald-700 text-white flex items-center gap-2 shadow-md shadow-emerald-600/20 active:scale-95 disabled:opacity-50"
                                    >
                                        {isGeneratingPDF ? <Loader2 className="w-3.5 h-3.5 animate-spin"/> : <FileDown className="w-3.5 h-3.5" />}
                                        Extract PDF ({selectedPlayerIds.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => exportPlayersToCSV(true)}
                                        className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider border flex items-center gap-1.5 transition-all ${
                                            isDark ? 'bg-zinc-900 border-zinc-700 text-emerald-300 hover:bg-zinc-800' : 'bg-white border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                                        }`}
                                    >
                                        <FileSpreadsheet className="w-3.5 h-3.5" />
                                        Excel ({selectedPlayerIds.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleSelectAllPlayers}
                                        className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider hover:underline ${
                                            isDark ? 'text-zinc-400 hover:text-white' : 'text-gray-600 hover:text-gray-900'
                                        }`}
                                    >
                                        Select All ({players.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleClearPlayerSelection}
                                        className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider text-red-500 hover:underline flex items-center gap-1`}
                                    >
                                        <X className="w-3 h-3" /> Clear
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className={`rounded-[2rem] border shadow-sm overflow-hidden ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200'}`}>
                            <div className="overflow-x-auto custom-scrollbar">
                                <table className="w-full text-left">
                                    <thead className={`border-b ${isDark ? 'bg-zinc-950/50 border-zinc-800' : 'bg-gray-50 border-gray-100'}`}>
                                        <tr>
                                            <th className="px-4 py-4 w-12 text-center">
                                                <button 
                                                    type="button"
                                                    onClick={handleSelectAllVisiblePlayers}
                                                    className="p-1 rounded-md hover:bg-zinc-800/60 dark:hover:bg-zinc-700/60 transition-colors inline-flex items-center justify-center cursor-pointer"
                                                    title={filteredPlayers.length > 0 && filteredPlayers.every(p => selectedPlayerIds.includes(String(p.id))) ? "Deselect all visible players" : "Select all visible players"}
                                                >
                                                    {filteredPlayers.length > 0 && filteredPlayers.every(p => selectedPlayerIds.includes(String(p.id))) ? (
                                                        <CheckSquare className="w-4 h-4 text-blue-500 dark:text-accent" />
                                                    ) : filteredPlayers.some(p => selectedPlayerIds.includes(String(p.id))) ? (
                                                        <div className="w-4 h-4 rounded border-2 border-blue-500 dark:border-accent flex items-center justify-center">
                                                            <div className="w-2 h-2 bg-blue-500 dark:bg-accent rounded-xs" />
                                                        </div>
                                                    ) : (
                                                        <Square className={`w-4 h-4 ${isDark ? 'text-zinc-600 hover:text-zinc-400' : 'text-gray-300 hover:text-gray-500'}`} />
                                                    )}
                                                </button>
                                            </th>
                                            <th className={`px-4 py-4 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Identity</th>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Set/Category</th>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Role</th>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Value (₹)</th>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Status</th>
                                            <th className="px-6 py-4 text-right"></th>
                                        </tr>
                                    </thead>
                                    <tbody className={`divide-y ${isDark ? 'divide-zinc-800' : 'divide-gray-100'}`}>
                                        {filteredPlayers.length > 0 ? (
                                            filteredPlayers.map(p => {
                                                const isSelected = selectedPlayerIds.includes(String(p.id));
                                                return (
                                                    <tr key={p.id} className={`transition-colors group ${isSelected ? (isDark ? 'bg-blue-950/20 hover:bg-blue-950/30' : 'bg-blue-50/70 hover:bg-blue-50') : (isDark ? 'hover:bg-zinc-800/50' : 'hover:bg-gray-50')}`}>
                                                        <td className="px-4 py-4 text-center" onClick={(e) => e.stopPropagation()}>
                                                            <button
                                                                type="button"
                                                                onClick={() => toggleSelectPlayer(String(p.id))}
                                                                className="p-1 rounded-md hover:bg-zinc-800/60 dark:hover:bg-zinc-700/60 transition-colors inline-flex items-center justify-center cursor-pointer"
                                                                title={isSelected ? "Deselect player" : "Select player for PDF export"}
                                                            >
                                                                {isSelected ? (
                                                                    <CheckSquare className="w-4 h-4 text-blue-500 dark:text-accent" />
                                                                ) : (
                                                                    <Square className={`w-4 h-4 ${isDark ? 'text-zinc-600 hover:text-zinc-400' : 'text-gray-300 hover:text-gray-500'}`} />
                                                                )}
                                                            </button>
                                                        </td>
                                                        <td className="px-4 py-4">
                                                        {(() => {
                                                            const rowReg = findPlayerRegistration(p, registrations);
                                                            const effectivePhoto = p.photoUrl || rowReg?.profilePic || '';
                                                            return (
                                                        <div className="flex items-center gap-3">
                                                            <div 
                                                                className={`w-10 h-10 rounded-xl overflow-hidden shadow-sm cursor-pointer transition-all border flex items-center justify-center ${isDark ? 'bg-zinc-950 border-zinc-800 hover:border-accent' : 'bg-gray-100 border-gray-200 hover:border-blue-400'}`}
                                                                onClick={() => effectivePhoto && setOverlayImage({ url: effectivePhoto, title: p.name, type: 'PLAYER', id: String(p.id), field: 'photoUrl' })}
                                                            >
                                                                {effectivePhoto ? (
                                                                    <MediaImage
                                                                        src={effectivePhoto}
                                                                        fallbackSrc={p.photoUrl && rowReg?.profilePic && rowReg.profilePic !== p.photoUrl ? rowReg.profilePic : undefined}
                                                                        fallbackElement={<User className={`w-5 h-5 ${isDark ? 'text-zinc-600' : 'text-gray-400'}`}/>}
                                                                        className="w-full h-full object-cover"
                                                                        referrerPolicy="no-referrer"
                                                                    />
                                                                ) : (
                                                                    <User className={`w-5 h-5 ${isDark ? 'text-zinc-700' : 'text-gray-300'}`}/>
                                                                )}
                                                            </div>
                                                            <div>
                                                                {(() => {
                                                                    const rowPhone = getPlayerFieldValue(p, rowReg, 'mobile', '');
                                                                    const rowJerseyName = getPlayerFieldValue(p, rowReg, 'jerseyName', '');
                                                                    const rowJerseyNo = getPlayerFieldValue(p, rowReg, 'jerseyNumber', '');
                                                                    const rowJerseySize = getPlayerFieldValue(p, rowReg, 'jerseySize', '');
                                                                    return (
                                                                        <>
                                                                            <div className="flex items-center gap-2">
                                                                                <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-md border ${isDark ? 'bg-zinc-800 border-zinc-700 text-accent' : 'bg-blue-50 border-blue-100 text-blue-600'}`}>
                                                                                    #{getPlayerFieldValue(p, rowReg, 'playerNumber', '-')}
                                                                                </span>
                                                                                <span className={`font-black text-sm uppercase leading-none ${isDark ? 'text-white' : 'text-gray-800'}`}>{p.name}</span>
                                                                            </div>
                                                                            <div className={`flex flex-wrap items-center gap-2 text-[9px] font-bold uppercase tracking-wider mt-1 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                                                                                {rowPhone ? (
                                                                                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-mono">
                                                                                        <Phone className="w-2.5 h-2.5" /> {rowPhone}
                                                                                    </span>
                                                                                ) : (
                                                                                    <span className="text-rose-500/80">No Phone Linked</span>
                                                                                )}
                                                                                {(rowJerseyName || rowJerseyNo || rowJerseySize) && (
                                                                                    <span className="opacity-75">
                                                                                        • J: {[rowJerseyName, rowJerseyNo ? `#${rowJerseyNo}` : '', rowJerseySize].filter(Boolean).join('/')}
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        </>
                                                                    );
                                                                })()}
                                                            </div>
                                                        </div>
                                                            );
                                                        })()}
                                                    </td>
                                                    <td className="px-6 py-4">
                                                        {/* In-place Category Dropdown without popups */}
                                                        <InPlaceDropdown
                                                            value={p.category || 'Standard'}
                                                            onChange={async (newCat) => {
                                                                try {
                                                                    await db.collection('auctions').doc(id!).collection('players').doc(String(p.id)).update({
                                                                        category: newCat,
                                                                        updatedAt: Date.now()
                                                                    });
                                                                    showNotification(`Category updated to ${newCat} for ${p.name}`, "success");
                                                                } catch (err: any) {
                                                                    showNotification("Failed to update: " + err.message, "error");
                                                                }
                                                            }}
                                                            options={Array.from(new Set(['Standard', ...(categories || []).map(c => c.name).filter(Boolean)]))}
                                                            isDark={isDark}
                                                            size="xs"
                                                            buttonClassName={(p.category || 'Standard') === 'Standard'
                                                                ? (isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:border-zinc-600' : 'bg-zinc-50 border-zinc-200 text-zinc-700 hover:border-zinc-300')
                                                                : (isDark ? 'bg-amber-950/40 border-amber-800 text-amber-300 hover:border-amber-700' : 'bg-amber-50 border-amber-200 text-amber-800 hover:border-amber-300')}
                                                        />
                                                    </td>
                                                    <td className="px-6 py-4">
                                                        {/* In-place Role Dropdown without popups */}
                                                        <InPlaceDropdown
                                                            value={p.role || 'All Rounder'}
                                                            onChange={async (newRole) => {
                                                                try {
                                                                    await db.collection('auctions').doc(id!).collection('players').doc(String(p.id)).update({
                                                                        role: newRole,
                                                                        updatedAt: Date.now()
                                                                    });
                                                                    showNotification(`Role updated to ${newRole} for ${p.name}`, "success");
                                                                } catch (err: any) {
                                                                    showNotification("Failed to update: " + err.message, "error");
                                                                }
                                                            }}
                                                            options={roles.length > 0 ? roles.map(r => r.name) : ['Batsman', 'Bowler', 'All Rounder', 'Wicketkeeper']}
                                                            isDark={isDark}
                                                            size="xs"
                                                            buttonClassName={isDark ? 'bg-zinc-800 border-zinc-700 text-accent hover:border-accent/50' : 'bg-blue-50 border-blue-200 text-blue-700 hover:border-blue-300'}
                                                        />
                                                    </td>
                                                    <td className={`px-6 py-4 font-mono font-black text-sm ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>₹{getEffectiveBasePrice(p, categories).toLocaleString()}</td>
                                                    <td className="px-6 py-4">
                                                        {/* In-place Status Dropdown & Team Assignment without popups */}
                                                        <div className="flex flex-col gap-1.5">
                                                            <InPlaceDropdown
                                                                value={p.status || 'POOL'}
                                                                onChange={(newStatus) => handleUpdatePlayerStatus(p.id, newStatus)}
                                                                options={['POOL', 'SOLD', 'UNSOLD']}
                                                                isDark={isDark}
                                                                size="xs"
                                                                buttonClassName={(p.status || 'POOL') === 'SOLD' 
                                                                    ? 'bg-green-600 border-green-700 text-white' 
                                                                    : (p.status || 'POOL') === 'UNSOLD' 
                                                                    ? 'bg-red-600 border-red-700 text-white' 
                                                                    : (isDark ? 'bg-zinc-800 border-zinc-700 text-blue-400' : 'bg-blue-50 border-blue-200 text-blue-600')}
                                                            />
                                                            <InPlaceDropdown
                                                                value={String(teams.find(t =>
                                                                    (p.soldToId && String(t.id) === String(p.soldToId)) ||
                                                                    ((p as any).teamId && String(t.id) === String((p as any).teamId)) ||
                                                                    t.name === p.soldTo ||
                                                                    String(t.id) === String(p.soldTo)
                                                                )?.id || '')}
                                                                placeholder={p.soldTo ? `${p.soldTo} (₹${Number(p.soldPrice !== undefined ? p.soldPrice : (p.basePrice || 0)).toLocaleString()})` : 'Assign Team...'}
                                                                onChange={async (teamId) => {
                                                                    if (!id) return;
                                                                    const matchesAssignedP = (item: any) =>
                                                                        String(item.id) === String(p.id) ||
                                                                        (p.registrationId && item.registrationId && String(item.registrationId) === String(p.registrationId)) ||
                                                                        (item.name && p.name && item.name.trim().toLowerCase() === p.name.trim().toLowerCase());

                                                                    if (!teamId || teamId === 'UNASSIGN') {
                                                                        await db.collection('auctions').doc(id).collection('players').doc(String(p.id)).update({
                                                                            soldTo: '',
                                                                            soldToId: '',
                                                                            teamId: '',
                                                                            status: 'POOL',
                                                                            soldPrice: 0,
                                                                            updatedAt: Date.now()
                                                                        });
                                                                        for (const t of teams) {
                                                                            const hasP = (t.players || []).some(matchesAssignedP);
                                                                            if (hasP) {
                                                                                const updatedSquad = (t.players || []).filter(item => !matchesAssignedP(item));
                                                                                const tPayload = await safeBuildTeamUpdatePayload(t, undefined, updatedSquad, { updatedAt: Date.now() });
                                                                                await db.collection('auctions').doc(id).collection('teams').doc(String(t.id)).update(tPayload);
                                                                            }
                                                                        }
                                                                        const draftHistory = auction?.draftBoardState?.history;
                                                                        if (Array.isArray(draftHistory) && draftHistory.some((h: any) => String(h.playerId) === String(p.id))) {
                                                                            await safeUpdateAuctionDoc(id, {
                                                                                'draftBoardState.history': draftHistory.filter((h: any) => String(h.playerId) !== String(p.id))
                                                                            }, db);
                                                                        }
                                                                        showNotification(`Player removed from team`, "success");
                                                                        return;
                                                                    }

                                                                    const team = teams.find(t => String(t.id) === teamId);
                                                                    if (team) {
                                                                        const price = p.soldPrice !== undefined && p.soldPrice > 0 ? p.soldPrice : (p.basePrice || 0);
                                                                        const updatedPlayerObj = compactTeamPlayerEntry({
                                                                            ...p,
                                                                            status: 'SOLD' as const,
                                                                            soldTo: team.name,
                                                                            soldToId: String(team.id),
                                                                            teamId: String(team.id),
                                                                            soldPrice: price
                                                                        });

                                                                        // 1. Update player doc with canonical soldTo + soldToId + teamId
                                                                        await db.collection('auctions').doc(id).collection('players').doc(String(p.id)).update({
                                                                            status: 'SOLD',
                                                                            soldTo: team.name,
                                                                            soldToId: String(team.id),
                                                                            teamId: String(team.id),
                                                                            soldPrice: price,
                                                                            updatedAt: Date.now()
                                                                        });

                                                                        // 2. Add to target team.players array (compacted & size-guarded)
                                                                        const currentTeamSquad = (team.players || []).filter(item => !matchesAssignedP(item));
                                                                        const teamPayload = await safeBuildTeamUpdatePayload(team, undefined, [...currentTeamSquad, updatedPlayerObj], { updatedAt: Date.now() });
                                                                        await db.collection('auctions').doc(id).collection('teams').doc(String(team.id)).update(teamPayload);

                                                                        // 3. Scrub from ALL other teams
                                                                        for (const otherTeam of teams) {
                                                                            if (String(otherTeam.id) !== String(team.id)) {
                                                                                const hasOldP = (otherTeam.players || []).some(matchesAssignedP);
                                                                                if (hasOldP) {
                                                                                    const cleanedSquad = (otherTeam.players || []).filter(item => !matchesAssignedP(item));
                                                                                    const otherPayload = await safeBuildTeamUpdatePayload(otherTeam, undefined, cleanedSquad, { updatedAt: Date.now() });
                                                                                    await db.collection('auctions').doc(id).collection('teams').doc(String(otherTeam.id)).update(otherPayload);
                                                                                }
                                                                            }
                                                                        }

                                                                        // 4. Keep draftBoardState.history synced & compact if drafted before reassignment
                                                                        const draftHistory = auction?.draftBoardState?.history;
                                                                        if (Array.isArray(draftHistory) && draftHistory.some((h: any) => String(h.playerId) === String(p.id))) {
                                                                            const updatedHistory = draftHistory.map((h: any) =>
                                                                                String(h.playerId) === String(p.id)
                                                                                    ? { ...h, teamId: String(team.id), teamName: team.name, teamLogo: compactMediaRef(team.logoUrl) || compactMediaRef(h.teamLogo) || '', playerPhoto: compactMediaRef(h.playerPhoto) }
                                                                                    : { ...h, teamLogo: compactMediaRef(h.teamLogo), playerPhoto: compactMediaRef(h.playerPhoto) }
                                                                            );
                                                                            await safeUpdateAuctionDoc(id, {
                                                                                'draftBoardState.history': updatedHistory
                                                                            }, db);
                                                                        }

                                                                        showNotification(`Assigned to ${team.name} directly`, "success");
                                                                    }
                                                                }}
                                                                options={[
                                                                    ...(p.soldTo ? [{ value: 'UNASSIGN', label: '✕ Remove from Team', badge: '' }] : []),
                                                                    ...teams.map(t => ({
                                                                        value: String(t.id),
                                                                        label: t.name,
                                                                        badge: `₹${t.budget}`
                                                                    }))
                                                                ]}
                                                                isDark={isDark}
                                                                size="xs"
                                                                buttonClassName={isDark ? 'bg-zinc-950 border-zinc-800 text-zinc-300' : 'bg-white border-gray-200 text-gray-700'}
                                                            />
                                                        </div>
                                                    </td>
                                                    <td className="px-6 py-4 text-right">
                                                        <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                            <button onClick={() => {
                                                                const matchedReg = findPlayerRegistration(p, registrations);
                                                                const customValues: Record<string, any> = {};
                                                                (regConfig.customFields || []).forEach(cf => {
                                                                    customValues[cf.id] = getPlayerFieldValue(p, matchedReg, cf.id, '');
                                                                });
                                                                setModalType('PLAYER');
                                                                setEditItem({
                                                                    ...p,
                                                                    _originalName: p.name,
                                                                    _linkedRegId: p.registrationId || matchedReg?.id || '',
                                                                    registrationId: p.registrationId || matchedReg?.id || '',
                                                                    playerNumber: getPlayerFieldValue(p, matchedReg, 'playerNumber', ''),
                                                                    mobile: getPlayerFieldValue(p, matchedReg, 'mobile', ''),
                                                                    dob: getPlayerFieldValue(p, matchedReg, 'dob', ''),
                                                                    gender: getPlayerFieldValue(p, matchedReg, 'gender', ''),
                                                                    jerseyName: getPlayerFieldValue(p, matchedReg, 'jerseyName', ''),
                                                                    jerseyNumber: getPlayerFieldValue(p, matchedReg, 'jerseyNumber', ''),
                                                                    jerseySize: getPlayerFieldValue(p, matchedReg, 'jerseySize', ''),
                                                                    ...customValues
                                                                });
                                                                setPreviewImage(p.photoUrl || matchedReg?.profilePic || '');
                                                                setShowModal(true);
                                                            }} className={`p-2 rounded-lg transition-colors ${isDark ? 'text-accent hover:bg-accent/10' : 'text-blue-500 hover:bg-blue-50'}`}><Edit className="w-4 h-4"/></button>
                                                            <button onClick={() => handleDelete('PLAYER', String(p.id))} className={`p-2 rounded-lg transition-colors ${isDark ? 'text-red-400 hover:bg-red-400/10' : 'text-red-400 hover:bg-red-50'}`}><Trash2 className="w-4 h-4"/></button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })
                                        ) : (
                                            <tr>
                                                <td colSpan={7} className="px-6 py-12 text-center">
                                                    <div className="flex flex-col items-center gap-2 opacity-40">
                                                        <Search className="w-10 h-10 mb-2" />
                                                        <p className="text-[11px] font-black uppercase tracking-widest">No players found matching your search</p>
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                    )
                )}

                {activeTab === 'REGISTRATION' && (
                    <div className="space-y-6 animate-fade-in">
                        <div className="bg-white rounded-[2rem] border border-gray-200 shadow-sm overflow-hidden">
                            <div className="p-8 border-b border-gray-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-6 bg-gradient-to-r from-blue-50/50 to-transparent">
                                <div className="flex items-center gap-4">
                                    <div className="bg-blue-600 p-3 rounded-2xl shadow-lg shadow-blue-600/20"><UserCheck className="w-6 h-6 text-white"/></div>
                                    <div>
                                        <h2 className="text-2xl font-black text-gray-800 tracking-tight uppercase">Registration Terminal</h2>
                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-1">Configure player signup protocols</p>
                                    </div>
                                </div>
                                <div className="flex flex-col md:flex-row items-center gap-4">
                                    <div className="flex flex-col items-end">
                                        <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Public Registration Link</p>
                                        <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-4 py-2 shadow-sm">
                                            <p className="text-[10px] font-mono text-gray-500 truncate max-w-[200px]">{`${window.location.origin.replace('-dev-', '-pre-')}/#/auction/${id}/register`}</p>
                                            <button 
                                                onClick={copyRegLink}
                                                className={`p-1.5 rounded-lg transition-all ${copySuccess ? 'text-green-500' : 'text-gray-400 hover:text-blue-600'}`}
                                            >
                                                {copySuccess ? <CheckIcon className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                            </button>
                                        </div>
                                    </div>
                                    <button 
                                        onClick={copyRegLink}
                                        className={`flex items-center gap-2 px-6 py-3 rounded-2xl text-[11px] font-black uppercase tracking-widest transition-all shadow-lg active:scale-95 ${
                                            copySuccess ? 'bg-green-600 shadow-green-600/20 text-white' : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-600/20 text-white'
                                        }`}
                                    >
                                        <Share2 className="w-4 h-4" /> {copySuccess ? 'Link Copied!' : 'Share Form Link'}
                                    </button>
                                    <div className="flex items-center gap-4 bg-white border border-gray-200 rounded-2xl px-6 py-3 shadow-sm">
                                        <label className="text-[11px] font-black text-gray-500 uppercase tracking-widest">Form URL Enabled</label>
                                        <button onClick={() => setRegConfig({...regConfig, isEnabled: !regConfig.isEnabled})} className={`transition-all active:scale-90 ${regConfig.isEnabled ? 'text-blue-600' : 'text-gray-300'}`}>{regConfig.isEnabled ? <ToggleRight className="w-10 h-10"/> : <ToggleLeft className="w-10 h-10"/>}</button>
                                    </div>
                                    <div className="flex items-center gap-4 bg-white border border-gray-200 rounded-2xl px-6 py-3 shadow-sm">
                                        <label className="text-[11px] font-black text-gray-500 uppercase tracking-widest">Accepting Players</label>
                                        <div className="flex gap-1.5">
                                            {[
                                                { value: 'OPEN', label: 'Accept' },
                                                { value: 'CLOSED', label: 'Close' }
                                            ].map(opt => {
                                                const isActive = (regConfig.registrationStatus || 'OPEN') === opt.value;
                                                return (
                                                    <button
                                                        key={opt.value}
                                                        type="button"
                                                        onClick={async () => {
                                                            const val = opt.value as 'OPEN' | 'CLOSED';
                                                            const updatedConfig = { ...regConfig, registrationStatus: val };
                                                            setRegConfig(updatedConfig);
                                                            if (id) {
                                                                try {
                                                                    await safeSaveAuctionDocument(id, { registrationConfig: updatedConfig }, db);
                                                                    showNotification(val === 'OPEN' ? "Registrations Accepted/Open!" : "Registrations Manually Closed!", "success");
                                                                } catch (err: any) {
                                                                    showNotification("Failed to update status: " + err.message, "error");
                                                                }
                                                            }
                                                        }}
                                                        className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all border ${
                                                            isActive
                                                            ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                                                            : 'bg-gray-50 text-gray-400 border-gray-100 hover:bg-gray-100'
                                                        }`}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            <div className="p-10 grid grid-cols-1 md:grid-cols-2 gap-12">
                                <div className="space-y-8">
                                    {/* Visibility & Access */}
                                    <div className="bg-white p-6 rounded-[1.5rem] border border-gray-200 shadow-sm space-y-6">
                                        <h3 className="text-[11px] font-black text-indigo-500 uppercase tracking-[0.25em] mb-2 flex items-center gap-2">
                                            <Eye className="w-4 h-4"/> Visibility & Access
                                        </h3>
                                        <div className="space-y-4">
                                            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-2xl border border-gray-100">
                                                <div>
                                                    <span className="text-[11px] font-black text-gray-700 block uppercase tracking-wide">Show on SM Sports Website</span>
                                                    <span className="text-[9px] text-gray-400 font-bold uppercase mt-1 block">Make this tournament visible in the public directory</span>
                                                </div>
                                                <button onClick={() => setRegConfig({...regConfig, isPublic: !regConfig.isPublic})} className={`transition-all active:scale-90 ${regConfig.isPublic ? 'text-indigo-600' : 'text-gray-300'}`}>
                                                    {regConfig.isPublic ? <ToggleRight className="w-8 h-8"/> : <ToggleLeft className="w-8 h-8"/>}
                                                </button>
                                            </div>
                                            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-2xl border border-gray-100">
                                                <div>
                                                    <span className="text-[11px] font-black text-gray-700 block uppercase tracking-wide">Hide Landing Page</span>
                                                    <span className="text-[9px] text-gray-400 font-bold uppercase mt-1 block">Skip "Join the Battle" and show form directly</span>
                                                </div>
                                                <button onClick={() => setRegConfig({...regConfig, hideLandingPage: !regConfig.hideLandingPage})} className={`transition-all active:scale-90 ${regConfig.hideLandingPage ? 'text-indigo-600' : 'text-gray-300'}`}>
                                                    {regConfig.hideLandingPage ? <ToggleRight className="w-8 h-8"/> : <ToggleLeft className="w-8 h-8"/>}
                                                </button>
                                            </div>
                                            <div className="flex items-center justify-between p-4 bg-gray-50 rounded-2xl border border-gray-100">
                                                <div>
                                                    <span className="text-[11px] font-black text-gray-700 block uppercase tracking-wide">Auto Approve Players</span>
                                                    <span className="text-[9px] text-gray-400 font-bold uppercase mt-1 block">Automatically approve and add registered players to pool</span>
                                                </div>
                                                <button onClick={() => setRegConfig({...regConfig, autoApprove: !regConfig.autoApprove})} className={`transition-all active:scale-90 ${regConfig.autoApprove ? 'text-indigo-600' : 'text-gray-300'}`}>
                                                    {regConfig.autoApprove ? <ToggleRight className="w-8 h-8"/> : <ToggleLeft className="w-8 h-8"/>}
                                                </button>
                                            </div>

                                            <div className="space-y-3">
                                                <div className="flex items-center justify-between">
                                                    <div>
                                                        <span className="text-[11px] font-black text-gray-700 block uppercase tracking-wide">Welcome Poster</span>
                                                        <span className="text-[9px] text-gray-400 font-bold uppercase mt-1 block">Show a custom poster instead of text briefing</span>
                                                    </div>
                                                    {regConfig.welcomePosterUrl && (
                                                        <button onClick={() => setRegConfig({...regConfig, welcomePosterUrl: ''})} className="text-red-500 hover:text-red-600">
                                                            <Trash2 className="w-4 h-4"/>
                                                        </button>
                                                    )}
                                                </div>
                                                <div onClick={() => welcomePosterInputRef.current?.click()} className="w-full min-h-[160px] h-48 bg-gray-50 border-2 border-dashed border-gray-200 rounded-2xl flex flex-col items-center justify-center cursor-pointer hover:bg-gray-100 transition-all overflow-hidden relative group p-2">
                                                    {regConfig.welcomePosterUrl ? (
                                                        <MediaImage src={regConfig.welcomePosterUrl} className="h-full w-full object-contain" />
                                                    ) : (
                                                        <div className="text-center p-2">
                                                            <ImageIcon className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                                                            <p className="text-[10px] font-black text-gray-400 uppercase">Upload Full Welcome Poster</p>
                                                            <p className="text-[8px] text-gray-400 font-medium mt-1">Displays full uncropped photo in tournament info</p>
                                                        </div>
                                                    )}
                                                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white text-xs font-bold">CHANGE POSTER</div>
                                                    <input ref={welcomePosterInputRef} type="file" className="hidden" accept="image/*" onChange={(e) => handleFileUpload(e, 'REG_WELCOME_POSTER')} />
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Default Fields Display */}
                                    <div className="bg-gray-50 p-6 rounded-[1.5rem] border border-gray-100">
                                        <h3 className="text-[11px] font-black text-gray-400 uppercase tracking-[0.25em] mb-4 flex items-center gap-2">
                                            <ListChecks className="w-4 h-4"/> Standard Form Fields
                                        </h3>
                                        <div className="space-y-2">
                                            {['Full Legal Name', 'Mobile Primary', 'Date of Birth', 'Skill Identity (Role)', 'Profile Asset (Photo)', 'Proof of Payment (Conditional)'].map(f => (
                                                <div key={f} className="flex items-center gap-2 text-[10px] font-bold text-gray-600 uppercase">
                                                    <CheckCircle className="w-3 h-3 text-green-500" /> {f}
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    <div>
                                        <h3 className="text-[11px] font-black text-blue-500 uppercase tracking-[0.25em] mb-6 flex items-center gap-2">
                                            <CreditCard className="w-4 h-4"/> Payment Configuration
                                        </h3>
                                        <div className="flex items-center justify-between p-6 bg-gray-50 border-2 rounded-[1.5rem] group cursor-pointer hover:border-blue-400 transition-all shadow-inner" onClick={() => setRegConfig({...regConfig, includePayment: !regConfig.includePayment})}>
                                            <div>
                                                <span className="text-sm font-black text-gray-700 block uppercase tracking-wide">Collect Registration Fee</span>
                                                <span className="text-[10px] text-gray-400 font-bold uppercase mt-1 block">Require proof of payment to sign up</span>
                                            </div>
                                            {regConfig.includePayment ? <CheckCircle className="w-8 h-8 text-blue-600"/> : <div className="w-8 h-8 border-2 border-gray-200 rounded-full"/>}
                                        </div>
                                    </div>
                                    
                                    {regConfig.includePayment && (
                                        <div className="p-6 bg-blue-50 border-2 border-blue-100 rounded-[2rem] space-y-6 animate-slide-up">
                                            <div>
                                                <label className="block text-[10px] font-black text-blue-500 uppercase tracking-widest mb-4">Select Gateway Logic</label>
                                                <div className="flex gap-3">
                                                    <button 
                                                        onClick={() => setRegConfig({...regConfig, paymentMethod: 'MANUAL'})}
                                                        className={`flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border-2 flex items-center justify-center gap-2 ${regConfig.paymentMethod === 'MANUAL' ? 'bg-white border-blue-400 text-blue-600 shadow-lg' : 'bg-transparent border-gray-200 text-gray-400 opacity-60'}`}
                                                    >
                                                        <QrCode className="w-4 h-4"/> Manual (UPI)
                                                    </button>
                                                    <button 
                                                        onClick={() => setRegConfig({...regConfig, paymentMethod: 'RAZORPAY'})}
                                                        className={`flex-1 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border-2 flex items-center justify-center gap-2 ${regConfig.paymentMethod === 'RAZORPAY' ? 'bg-white border-blue-400 text-blue-600 shadow-lg' : 'bg-transparent border-gray-200 text-gray-400 opacity-60'}`}
                                                    >
                                                        <Zap className="w-4 h-4"/> Razorpay
                                                    </button>
                                                </div>
                                            </div>

                                            <div>
                                                <label className="block text-[10px] font-black text-gray-500 uppercase mb-2 ml-1">Fee Amount (₹)</label>
                                                <div className="relative">
                                                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-black">₹</span>
                                                    <input type="number" className="w-full bg-white border-2 border-gray-100 rounded-xl px-8 py-3 text-sm font-black text-gray-700 focus:border-blue-400 outline-none" value={regConfig.fee} onChange={e => setRegConfig({...regConfig, fee: Number(e.target.value)})} />
                                                </div>
                                            </div>

                                            {regConfig.paymentMethod === 'RAZORPAY' && (
                                                <div className="space-y-4 animate-fade-in">
                                                    {/* API Credentials */}
                                                    <div className="bg-gradient-to-br from-indigo-900 to-indigo-950 p-6 rounded-2xl shadow-xl border border-indigo-500/20 space-y-4">
                                                        <div className="flex items-center justify-between">
                                                            <div className="flex items-center gap-2.5">
                                                                <div className="bg-indigo-500/20 p-2 rounded-xl text-indigo-300">
                                                                    <Key className="w-4 h-4" />
                                                                </div>
                                                                <div>
                                                                    <span className="text-[11px] font-black text-white uppercase tracking-wider block">Razorpay API Credentials</span>
                                                                    <span className="text-[9px] font-bold text-indigo-300/70 uppercase tracking-widest">Client &amp; Server Order Generation</span>
                                                                </div>
                                                            </div>
                                                            <span className="bg-indigo-500/30 text-indigo-200 text-[8px] font-black uppercase px-2.5 py-1 rounded-full border border-indigo-400/30">
                                                                Production Ready
                                                            </span>
                                                        </div>

                                                        <div>
                                                            <label className="block text-[9px] font-black text-indigo-200 uppercase tracking-widest mb-1.5">
                                                                Key ID
                                                            </label>
                                                            <input 
                                                                type="text" 
                                                                className="w-full bg-black/40 border border-indigo-400/30 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-white placeholder:text-white/30 outline-none focus:border-indigo-400 transition-all" 
                                                                value={regConfig.razorpayKey || ''} 
                                                                onChange={e => setRegConfig({...regConfig, razorpayKey: e.target.value})} 
                                                                placeholder="rzp_live_xxxxxxxxxxxx or rzp_test_xxxxxxxxxxxx" 
                                                            />
                                                        </div>

                                                        <div>
                                                            <div className="flex items-center justify-between mb-1.5">
                                                                <label className="text-[9px] font-black text-indigo-200 uppercase tracking-widest">
                                                                    Key Secret (Kept Secure on Server)
                                                                </label>
                                                                <button 
                                                                    type="button" 
                                                                    onClick={() => setShowRazorpaySecret(!showRazorpaySecret)}
                                                                    className="text-[9px] font-bold text-indigo-300 hover:text-white uppercase tracking-wider flex items-center gap-1"
                                                                >
                                                                    {showRazorpaySecret ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                                                    {showRazorpaySecret ? 'Hide' : 'Show'}
                                                                </button>
                                                            </div>
                                                            <input 
                                                                type={showRazorpaySecret ? "text" : "password"} 
                                                                className="w-full bg-black/40 border border-indigo-400/30 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-white placeholder:text-white/30 outline-none focus:border-indigo-400 transition-all" 
                                                                value={regConfig.razorpaySecret || ''} 
                                                                onChange={e => setRegConfig({...regConfig, razorpaySecret: e.target.value})} 
                                                                placeholder="••••••••••••••••••••••••" 
                                                            />
                                                        </div>
                                                    </div>

                                                    {/* Webhook Configuration for UPI & Background App Closures */}
                                                    <div className="bg-gradient-to-br from-emerald-950/80 to-slate-900 p-6 rounded-2xl shadow-xl border border-emerald-500/30 space-y-4">
                                                        <div className="flex items-center justify-between">
                                                            <div className="flex items-center gap-2.5">
                                                                <div className="bg-emerald-500/20 p-2 rounded-xl text-emerald-400">
                                                                    <Zap className="w-4 h-4" />
                                                                </div>
                                                                <div>
                                                                    <span className="text-[11px] font-black text-emerald-300 uppercase tracking-wider block">Webhook Sync (Optional)</span>
                                                                    <span className="text-[9px] font-bold text-emerald-400/70 uppercase tracking-widest">Payments confirm automatically on redirect return without any webhook setup</span>
                                                                </div>
                                                            </div>
                                                            <span className="bg-emerald-500/20 text-emerald-300 text-[8px] font-black uppercase px-2.5 py-1 rounded-full border border-emerald-400/30">
                                                                Optional
                                                            </span>
                                                        </div>

                                                        <div>
                                                            <label className="block text-[9px] font-black text-emerald-300/80 uppercase tracking-widest mb-1.5">
                                                                Your Webhook URL (Copy into Razorpay Dashboard)
                                                            </label>
                                                            <div className="flex items-center gap-2">
                                                                <input 
                                                                    readOnly 
                                                                    className="flex-1 bg-black/50 border border-emerald-500/30 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-emerald-200 outline-none select-all"
                                                                    value="https://www.smsportslive.in/api/razorpay-webhook"
                                                                />
                                                                <button
                                                                    type="button"
                                                                    onClick={copyWebhookUrl}
                                                                    className={`px-4 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-all shadow-md active:scale-95 ${
                                                                        webhookCopied ? 'bg-emerald-500 text-black' : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                                                    }`}
                                                                >
                                                                    {webhookCopied ? <CheckIcon className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                                                    {webhookCopied ? 'Copied' : 'Copy'}
                                                                </button>
                                                            </div>
                                                        </div>

                                                        <div>
                                                            <div className="flex items-center justify-between mb-1.5">
                                                                <label className="text-[9px] font-black text-emerald-300/80 uppercase tracking-widest">
                                                                    Webhook Secret (for HMAC SHA-256 verification)
                                                                </label>
                                                                <button 
                                                                    type="button" 
                                                                    onClick={() => setShowWebhookSecret(!showWebhookSecret)}
                                                                    className="text-[9px] font-bold text-emerald-400 hover:text-white uppercase tracking-wider flex items-center gap-1"
                                                                >
                                                                    {showWebhookSecret ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                                                                    {showWebhookSecret ? 'Hide' : 'Show'}
                                                                </button>
                                                            </div>
                                                            <input 
                                                                type={showWebhookSecret ? "text" : "password"} 
                                                                className="w-full bg-black/40 border border-emerald-500/30 rounded-xl px-4 py-2.5 text-xs font-mono font-bold text-emerald-100 placeholder:text-white/30 outline-none focus:border-emerald-400 transition-all" 
                                                                value={regConfig.razorpayWebhookSecret || ''} 
                                                                onChange={e => setRegConfig({...regConfig, razorpayWebhookSecret: e.target.value})} 
                                                                placeholder="Enter Webhook Secret set in Razorpay" 
                                                            />
                                                        </div>

                                                        <div className="bg-black/30 rounded-xl p-3 border border-emerald-500/20 text-[9px] text-emerald-300/80 space-y-1">
                                                            <p className="font-bold uppercase tracking-wider text-emerald-400">Setup Steps in Razorpay Dashboard:</p>
                                                            <p>1. Go to <b>Settings &gt; Webhooks &gt; Add New Webhook</b>.</p>
                                                            <p>2. Paste the Webhook URL above, and enter your secret.</p>
                                                            <p>3. Select active events: <b>payment.captured</b>, <b>order.paid</b>, and <b>payment.failed</b>.</p>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}

                                            {regConfig.paymentMethod === 'MANUAL' && (
                                                <div className="space-y-6 animate-fade-in">
                                                    <div className="grid grid-cols-2 gap-4">
                                                        <div>
                                                            <label className="block text-[10px] font-black text-gray-500 uppercase mb-1">UPI ID</label>
                                                            <input className="w-full border rounded-xl p-2.5 text-xs font-bold" value={regConfig.upiId} onChange={e => setRegConfig({...regConfig, upiId: e.target.value})} placeholder="someone@upi" />
                                                        </div>
                                                        <div>
                                                            <label className="block text-[10px] font-black text-gray-500 uppercase mb-1">Account Name</label>
                                                            <input className="w-full border rounded-xl p-2.5 text-xs font-bold" value={regConfig.upiName} onChange={e => setRegConfig({...regConfig, upiName: e.target.value})} placeholder="Official Name" />
                                                        </div>
                                                    </div>
                                                    <div>
                                                        <label className="block text-[10px] font-black text-gray-500 uppercase mb-3">UPI QR Code Deployment</label>
                                                        <div onClick={() => qrInputRef.current?.click()} className="w-full h-48 bg-white border-2 border-dashed border-gray-200 rounded-3xl flex flex-col items-center justify-center cursor-pointer hover:bg-gray-50 transition-all overflow-hidden relative group">
                                                            {regConfig.qrCodeUrl ? (
                                                                <MediaImage src={regConfig.qrCodeUrl} className="h-full w-full object-contain p-4" referrerPolicy="no-referrer" />
                                                            ) : (
                                                                <div className="text-center">
                                                                    <QrCode className="w-10 h-10 mx-auto mb-2 text-gray-200" />
                                                                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Push QR Source</p>
                                                                </div>
                                                            )}
                                                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                                                <Upload className="text-white w-6 h-6" />
                                                            </div>
                                                            <input ref={qrInputRef} type="file" className="hidden" accept="image/*" onChange={(e) => handleFileUpload(e, 'QR')} />
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-8">
                                    {/* Basic Fields Management */}
                                    <div className="bg-white p-6 rounded-[1.5rem] border border-gray-200 shadow-sm">
                                        <h3 className="text-[11px] font-black text-blue-500 uppercase tracking-[0.25em] mb-6 flex items-center gap-2">
                                            <User className="w-4 h-4"/> Basic Form Fields
                                        </h3>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            {[
                                                { id: 'name', label: 'Player Name' },
                                                { id: 'dob', label: 'Date of Birth' },
                                                { id: 'photo', label: 'Player Photo' },
                                                { id: 'mobile', label: 'Mobile Number' },
                                                { id: 'gender', label: 'Gender' },
                                                { id: 'role', label: 'Player Role' }
                                            ].map(field => (
                                                <div key={field.id} className="p-4 bg-gray-50 rounded-xl border border-gray-100 flex items-center justify-between">
                                                    <div>
                                                        <p className="text-xs font-black uppercase text-gray-800">{field.label}</p>
                                                        <div className="flex items-center gap-4 mt-2">
                                                            <label className="flex items-center gap-2 cursor-pointer">
                                                                <input 
                                                                    type="checkbox" 
                                                                    className="w-3 h-3 rounded text-blue-600"
                                                                    checked={regConfig.basicFields?.[field.id as keyof typeof regConfig.basicFields]?.show ?? true}
                                                                    onChange={e => {
                                                                        const basicFields = { ...regConfig.basicFields };
                                                                        // @ts-ignore
                                                                        basicFields[field.id] = { ...basicFields[field.id], show: e.target.checked };
                                                                        setRegConfig({ ...regConfig, basicFields: basicFields as any });
                                                                    }}
                                                                />
                                                                <span className="text-[9px] font-bold uppercase text-gray-500">Show</span>
                                                            </label>
                                                            <label className="flex items-center gap-2 cursor-pointer">
                                                                <input 
                                                                    type="checkbox" 
                                                                    className="w-3 h-3 rounded text-blue-600"
                                                                    checked={regConfig.basicFields?.[field.id as keyof typeof regConfig.basicFields]?.required ?? true}
                                                                    onChange={e => {
                                                                        const basicFields = { ...regConfig.basicFields };
                                                                        // @ts-ignore
                                                                        basicFields[field.id] = { ...basicFields[field.id], required: e.target.checked };
                                                                        setRegConfig({ ...regConfig, basicFields: basicFields as any });
                                                                    }}
                                                                />
                                                                <span className="text-[9px] font-bold uppercase text-gray-500">Required</span>
                                                            </label>
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Custom Fields Management */}
                                    <div className="bg-white p-6 rounded-[1.5rem] border border-gray-200 shadow-sm">
                                        <h3 className="text-[11px] font-black text-indigo-500 uppercase tracking-[0.25em] mb-6 flex items-center gap-2">
                                            <ListPlus className="w-4 h-4"/> Custom Form Fields
                                        </h3>
                                        <div className="space-y-4 mb-8">
                                            {(regConfig.customFields || []).map((field, idx) => (
                                                <div key={`${field.id || 'field'}-${idx}`} className="flex items-center justify-between p-4 bg-gray-50 rounded-xl border border-gray-100 group">
                                                    <div className="flex items-center gap-3">
                                                        <div className="bg-white p-2 rounded-lg text-indigo-600 shadow-sm">
                                                            {field.type === 'text' ? <Type className="w-4 h-4"/> : field.type === 'number' ? <Hash className="w-4 h-4"/> : <ChevronDownCircle className="w-4 h-4"/>}
                                                        </div>
                                                        <div>
                                                            <p className="text-xs font-black uppercase text-gray-800">{field.label}</p>
                                                            <p className="text-[8px] font-bold text-gray-400 uppercase">{field.type} • {field.required ? 'Required' : 'Optional'}</p>
                                                        </div>
                                                    </div>
                                                    <button onClick={() => removeCustomField(field.id)} className="text-red-400 hover:text-red-600 transition-colors opacity-0 group-hover:opacity-100"><Trash2 className="w-4 h-4"/></button>
                                                </div>
                                            ))}
                                            {(!regConfig.customFields || regConfig.customFields.length === 0) && (
                                                <p className="text-[10px] text-gray-400 italic text-center py-4">No custom fields defined</p>
                                            )}
                                        </div>

                                        <div className="p-5 bg-indigo-50/50 rounded-2xl border-2 border-dashed border-indigo-100 space-y-4">
                                            <p className="text-[9px] font-black text-indigo-400 uppercase tracking-widest text-center">Establish New Field Node</p>
                                            <input 
                                                className="w-full bg-white border border-gray-200 rounded-lg px-4 py-2.5 text-xs font-bold outline-none" 
                                                placeholder="Label (e.g. Father's Name)" 
                                                value={newField.label}
                                                onChange={e => setNewField({...newField, label: e.target.value})}
                                            />
                                            <div className="grid grid-cols-2 gap-2">
                                                <div className="grid grid-cols-3 gap-2">
                                                    {[
                                                        { id: 'text', label: 'Text Input', icon: <Type className="w-4 h-4"/> },
                                                        { id: 'number', label: 'Number Input', icon: <Hash className="w-4 h-4"/> },
                                                        { id: 'select', label: 'Dropdown', icon: <ChevronDownCircle className="w-4 h-4"/> }
                                                    ].map(t => (
                                                        <button 
                                                            key={t.id}
                                                            type="button"
                                                            onClick={() => setNewField({...newField, type: t.id as any})}
                                                            className={`px-3 py-2 rounded-lg text-[10px] font-bold uppercase border transition-all flex flex-col items-center gap-1 ${newField.type === t.id ? 'bg-indigo-600 border-indigo-600 text-white shadow-md' : 'bg-white border-gray-200 text-gray-400 hover:border-gray-300'}`}
                                                        >
                                                            {t.icon}
                                                            {t.label}
                                                        </button>
                                                    ))}
                                                </div>
                                                <button 
                                                    onClick={() => setNewField({...newField, required: !newField.required})}
                                                    className={`px-3 py-2 rounded-lg text-[10px] font-bold uppercase border transition-all ${newField.required ? 'bg-indigo-600 border-indigo-600 text-white shadow-md' : 'bg-white border-gray-200 text-gray-400'}`}
                                                >
                                                    {newField.required ? 'Required' : 'Optional'}
                                                </button>
                                            </div>

                                            {newField.type === 'select' && (
                                                <div className="space-y-2">
                                                    <div className="flex gap-2">
                                                        <input className="flex-1 border rounded-lg px-3 py-2 text-[10px] font-bold" placeholder="Add Option" value={optionInput} onChange={e => setOptionInput(e.target.value)} />
                                                        <button onClick={addOptionToField} className="bg-indigo-600 text-white px-3 rounded-lg"><Plus className="w-4 h-4"/></button>
                                                    </div>
                                                    <div className="flex flex-wrap gap-1">
                                                        {newField.options?.map((o, i) => (
                                                            <span key={i} className="bg-white px-2 py-1 rounded text-[8px] font-black text-indigo-600 border border-indigo-100 flex items-center gap-1">{o} <X className="w-2 h-2 cursor-pointer" onClick={() => setNewField({...newField, options: newField.options?.filter((_, idx) => idx !== i)})} /></span>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            <button 
                                                onClick={addCustomField}
                                                disabled={!newField.label}
                                                className="w-full bg-white hover:bg-indigo-600 hover:text-white text-indigo-600 border border-indigo-200 font-black py-2.5 rounded-xl text-[10px] uppercase tracking-widest transition-all disabled:opacity-50"
                                            >
                                                <Plus className="w-3 h-3 inline mr-1" /> Add Field Node
                                            </button>
                                        </div>
                                    </div>

                                    <div>
                                        <h3 className="text-[11px] font-black text-blue-500 uppercase tracking-[0.25em] mb-6 flex items-center gap-2">
                                            <AlignLeft className="w-4 h-4"/> Terms & Legal Identity
                                        </h3>
                                        <textarea 
                                            className="w-full border-2 border-gray-100 rounded-[1.5rem] p-6 text-xs font-bold text-gray-600 h-48 focus:border-blue-400 outline-none transition-all shadow-inner bg-gray-50/50"
                                            placeholder="Enter your tournament terms and conditions..."
                                            value={regConfig.terms}
                                            onChange={e => setRegConfig({...regConfig, terms: e.target.value})}
                                        />
                                    </div>

                                    <div>
                                        <h3 className="text-[11px] font-black text-red-500 uppercase tracking-[0.25em] mb-6 flex items-center gap-2">
                                            <ShieldCheck className="w-4 h-4"/> Rules & Regulations
                                        </h3>
                                        <textarea 
                                            className="w-full border-2 border-gray-100 rounded-[1.5rem] p-6 text-xs font-bold text-gray-600 h-48 focus:border-red-400 outline-none transition-all shadow-inner bg-gray-50/50"
                                            placeholder="Enter detailed rules and regulations for players..."
                                            value={regConfig.rules || ''}
                                            onChange={e => setRegConfig({...regConfig, rules: e.target.value})}
                                        />
                                    </div>

                                    <div>
                                        <h3 className="text-[11px] font-black text-green-500 uppercase tracking-[0.25em] mb-6 flex items-center gap-2">
                                            <CheckCircle className="w-4 h-4"/> Success Message
                                        </h3>
                                        <textarea 
                                            className="w-full border-2 border-gray-100 rounded-[1.5rem] p-6 text-xs font-bold text-gray-600 h-24 focus:border-green-400 outline-none transition-all shadow-inner bg-gray-50/50"
                                            placeholder="Custom message to show after successful registration (optional)..."
                                            value={regConfig.customSuccessMessage || ''}
                                            onChange={e => setRegConfig({...regConfig, customSuccessMessage: e.target.value})}
                                        />
                                        <p className="text-[9px] font-bold text-gray-400 uppercase mt-2 ml-2 tracking-widest">This message appears in the popup after a player submits the form.</p>
                                    </div>

                                    <div className="bg-white p-6 rounded-[1.5rem] border border-gray-200 shadow-sm space-y-6">
                                        <h3 className="text-[11px] font-black text-orange-500 uppercase tracking-[0.25em] mb-2 flex items-center gap-2">
                                            <Users className="w-4 h-4"/> Capacity & Limits
                                        </h3>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-500 uppercase mb-2">Maximum Player Registrations</label>
                                            <input 
                                                type="number"
                                                className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 text-xs font-bold text-gray-700 focus:border-orange-400 outline-none transition-all"
                                                placeholder="e.g. 100 (0 for unlimited)"
                                                value={regConfig.maxRegistrations || ''}
                                                onChange={e => setRegConfig({...regConfig, maxRegistrations: parseInt(e.target.value) || 0})}
                                            />
                                            <p className="text-[9px] font-bold text-gray-400 uppercase mt-2 ml-2 tracking-widest">Registration will auto-close once this limit of APPROVED players is reached.</p>
                                        </div>

                                        <div className="flex items-center justify-between pt-4 border-t border-gray-100">
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-500 uppercase">Reserve Slots for Late Registration</label>
                                                <p className="text-[9px] font-bold text-gray-400 uppercase tracking-widest">Hold a portion of your total slots for specific friends.</p>
                                            </div>
                                            <label className="relative inline-flex items-center cursor-pointer">
                                                <input 
                                                    type="checkbox" 
                                                    className="sr-only peer"
                                                    checked={regConfig.reserveSlotsEnabled || false}
                                                    onChange={e => setRegConfig({...regConfig, reserveSlotsEnabled: e.target.checked})}
                                                />
                                                <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-orange-500"></div>
                                            </label>
                                        </div>

                                        {regConfig.reserveSlotsEnabled && (
                                            <div className="pt-4 border-t border-gray-100 animate-in fade-in slide-in-from-top-2 duration-300">
                                                <label className="block text-[10px] font-black text-gray-500 uppercase mb-2">Slots to Hold (Reserve Count)</label>
                                                <input 
                                                    type="number"
                                                    className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 text-xs font-bold text-gray-700 focus:border-orange-400 outline-none transition-all"
                                                    placeholder="e.g. 15"
                                                    value={regConfig.reserveSlotsCount || ''}
                                                    onChange={e => setRegConfig({...regConfig, reserveSlotsCount: parseInt(e.target.value) || 0})}
                                                />
                                                <p className="text-[9px] font-bold text-gray-400 uppercase mt-2 ml-2 tracking-widest">
                                                    Registration form will close for public after reaching {Math.max(0, (regConfig.maxRegistrations || 0) - (regConfig.reserveSlotsCount || 0))} slots.
                                                </p>
                                            </div>
                                        )}
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-500 uppercase mb-2">Closed Form Message</label>
                                            <textarea 
                                                className="w-full border-2 border-gray-100 rounded-xl p-4 text-xs font-bold text-gray-600 h-24 focus:border-orange-400 outline-none transition-all bg-gray-50/50"
                                                placeholder="Message to show when registration is closed or limit reached..."
                                                value={regConfig.closedMessage || ''}
                                                onChange={e => setRegConfig({...regConfig, closedMessage: e.target.value})}
                                            />
                                        </div>
                                        <div className="pt-4 border-t border-gray-100">
                                            <label className="block text-[10px] font-black text-gray-500 uppercase mb-2">Slots Filling Progress Bar Display</label>
                                            <div className="flex gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setRegConfig({...regConfig, hideProgressBar: false})}
                                                    className={`flex-1 py-3 px-4 rounded-xl border-2 text-xs font-black uppercase tracking-wider transition-all text-center ${
                                                        !regConfig.hideProgressBar 
                                                            ? 'bg-orange-500/10 border-orange-500 text-orange-600' 
                                                            : 'bg-gray-50 border-gray-100 text-gray-400 hover:bg-gray-100 hover:text-gray-600'
                                                    }`}
                                                >
                                                    Show Progress Bar
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setRegConfig({...regConfig, hideProgressBar: true})}
                                                    className={`flex-1 py-3 px-4 rounded-xl border-2 text-xs font-black uppercase tracking-wider transition-all text-center ${
                                                        regConfig.hideProgressBar 
                                                            ? 'bg-orange-500/10 border-orange-500 text-orange-600' 
                                                            : 'bg-gray-50 border-gray-200 text-gray-400 hover:bg-gray-100 hover:text-gray-600'
                                                    }`}
                                                >
                                                    Hide Progress Bar
                                                </button>
                                            </div>
                                            {/*
                                                className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 text-xs font-bold text-gray-700 focus:border-orange-400 outline-none transition-all"
                                                value={regConfig.hideProgressBar ? "hide" : "show"}
                                                onChange={e => setRegConfig({...regConfig, hideProgressBar: e.target.value === "hide"})}
                                            >
                                                <option value="show">Show Progress Bar</option>
                                                <option value="hide">Hide Progress Bar</option>
                                            */}<div className="hidden pointer-events-none select-none opacity-0" style={{display: 'none'}}>
                                            </div>
                                            <p className="text-[9px] font-bold text-gray-400 uppercase mt-2 ml-2 tracking-widest">
                                                Control whether players can see the real-time slot filling progress bar on the registration form.
                                            </p>
                                        </div>
                                        <div className="flex items-center justify-between pt-4 border-t border-gray-50">
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-500 uppercase">Enable Waitlist</label>
                                                <p className="text-[9px] font-bold text-gray-400 uppercase tracking-widest">Collect names/numbers after slots are full.</p>
                                            </div>
                                            <label className="relative inline-flex items-center cursor-pointer">
                                                <input 
                                                    type="checkbox" 
                                                    className="sr-only peer"
                                                    checked={regConfig.enableWaitlist || false}
                                                    onChange={e => setRegConfig({...regConfig, enableWaitlist: e.target.checked})}
                                                />
                                                <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-orange-500"></div>
                                            </label>
                                        </div>
                                        {regConfig.enableWaitlist && (
                                            <div className="pt-4 border-t border-gray-50 animate-in fade-in slide-in-from-top-2 duration-300">
                                                <label className="block text-[10px] font-black text-gray-500 uppercase mb-2">Waitlist Section Message</label>
                                                <textarea 
                                                    className="w-full border-2 border-gray-100 rounded-xl p-4 text-xs font-bold text-gray-600 h-20 focus:border-orange-400 outline-none transition-all bg-gray-50/50"
                                                    placeholder="Custom message to show in the waitlist section..."
                                                    value={regConfig.waitlistMessage || ''}
                                                    onChange={e => setRegConfig({...regConfig, waitlistMessage: e.target.value})}
                                                />
                                                <p className="text-[9px] font-bold text-gray-400 uppercase mt-2 ml-2 tracking-widest">This message appears above the waitlist form when registration is closed.</p>
                                            </div>
                                        )}
                                    </div>

                                    <div className="bg-white p-6 rounded-[1.5rem] border border-gray-200 shadow-sm space-y-6">
                                        <h3 className="text-[11px] font-black text-blue-600 uppercase tracking-[0.25em] mb-2 flex items-center gap-2">
                                            <ShieldCheck className="w-4 h-4"/> Registration Access
                                        </h3>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 flex items-center justify-between">
                                                <div>
                                                    <p className="text-xs font-black uppercase text-gray-800">Captain Codes</p>
                                                    <p className="text-[9px] font-bold text-gray-400 uppercase tracking-widest">Enable captain-only registration codes</p>
                                                </div>
                                                <label className="relative inline-flex items-center cursor-pointer">
                                                    <input 
                                                        type="checkbox" 
                                                        className="sr-only peer"
                                                        checked={regConfig.enableCaptainCodes ?? true}
                                                        onChange={e => setRegConfig({...regConfig, enableCaptainCodes: e.target.checked})}
                                                    />
                                                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                                                </label>
                                            </div>
                                            <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 flex items-center justify-between">
                                                <div>
                                                    <p className="text-xs font-black uppercase text-gray-800">Player Codes</p>
                                                    <p className="text-[9px] font-bold text-gray-400 uppercase tracking-widest">Enable team-specific player codes</p>
                                                </div>
                                                <label className="relative inline-flex items-center cursor-pointer">
                                                    <input 
                                                        type="checkbox" 
                                                        className="sr-only peer"
                                                        checked={regConfig.enablePlayerCodes ?? true}
                                                        onChange={e => setRegConfig({...regConfig, enablePlayerCodes: e.target.checked})}
                                                    />
                                                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                                                </label>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="bg-white p-6 rounded-[1.5rem] border border-gray-200 shadow-sm space-y-6">
                                        <div className="flex items-center justify-between">
                                            <h3 className="text-[11px] font-black text-indigo-600 uppercase tracking-[0.25em] flex items-center gap-2">
                                                <Tag className="w-4 h-4"/> Jersey Details
                                            </h3>
                                            <label className="relative inline-flex items-center cursor-pointer">
                                                <input 
                                                    type="checkbox" 
                                                    className="sr-only peer"
                                                    checked={regConfig.jerseyDetailsEnabled || false}
                                                    onChange={e => setRegConfig({...regConfig, jerseyDetailsEnabled: e.target.checked})}
                                                />
                                                <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
                                            </label>
                                        </div>
                                        {regConfig.jerseyDetailsEnabled && (
                                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 animate-in fade-in slide-in-from-top-2 duration-300">
                                                {[
                                                    { id: 'name', label: 'Name on Jersey' },
                                                    { id: 'number', label: 'Number on Jersey' },
                                                    { id: 'size', label: 'Jersey Size' }
                                                ].map(field => (
                                                    <div key={field.id} className="p-4 bg-gray-50 rounded-xl border border-gray-100">
                                                        <p className="text-[10px] font-black uppercase text-gray-800 mb-2">{field.label}</p>
                                                        <div className="flex items-center gap-4">
                                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                                <input 
                                                                    type="checkbox" 
                                                                    className="w-3 h-3 rounded text-indigo-600"
                                                                    checked={(regConfig.jerseyFields?.[field.id as keyof typeof regConfig.jerseyFields] as any)?.show ?? true}
                                                                    onChange={e => {
                                                                        const fields = { ...regConfig.jerseyFields };
                                                                        // @ts-ignore
                                                                        fields[field.id] = { ...(fields[field.id] || {}), show: e.target.checked };
                                                                        setRegConfig({ ...regConfig, jerseyFields: fields as any });
                                                                    }}
                                                                />
                                                                <span className="text-[8px] font-bold uppercase text-gray-500">Show</span>
                                                            </label>
                                                            <label className="flex items-center gap-1.5 cursor-pointer">
                                                                <input 
                                                                    type="checkbox" 
                                                                    className="w-3 h-3 rounded text-indigo-600"
                                                                    checked={(regConfig.jerseyFields?.[field.id as keyof typeof regConfig.jerseyFields] as any)?.required ?? true}
                                                                    onChange={e => {
                                                                        const fields = { ...regConfig.jerseyFields };
                                                                        // @ts-ignore
                                                                        fields[field.id] = { ...(fields[field.id] || {}), required: e.target.checked };
                                                                        setRegConfig({ ...regConfig, jerseyFields: fields as any });
                                                                    }}
                                                                />
                                                                <span className="text-[8px] font-bold uppercase text-gray-500">Required</span>
                                                            </label>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    <div className="bg-white p-6 rounded-[1.5rem] border border-gray-200 shadow-sm space-y-6">
                                        <h3 className="text-[11px] font-black text-blue-500 uppercase tracking-[0.25em] mb-2 flex items-center gap-2">
                                            <Phone className="w-4 h-4"/> Organizer Contacts
                                        </h3>
                                        <div className="space-y-4">
                                            {(regConfig.organizerContacts || []).map((contact, idx) => (
                                                <div key={idx} className="flex gap-4 items-end bg-gray-50 p-4 rounded-2xl border border-gray-100">
                                                    <div className="flex-1">
                                                        <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">Name</label>
                                                        <input 
                                                            className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs font-bold"
                                                            value={contact.name}
                                                            onChange={e => {
                                                                const newContacts = [...(regConfig.organizerContacts || [])];
                                                                newContacts[idx].name = e.target.value;
                                                                setRegConfig({...regConfig, organizerContacts: newContacts});
                                                            }}
                                                        />
                                                    </div>
                                                    <div className="flex-1">
                                                        <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">Phone</label>
                                                        <input 
                                                            className="w-full bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs font-bold"
                                                            value={contact.phone}
                                                            onChange={e => {
                                                                const newContacts = [...(regConfig.organizerContacts || [])];
                                                                newContacts[idx].phone = e.target.value;
                                                                setRegConfig({...regConfig, organizerContacts: newContacts});
                                                            }}
                                                        />
                                                    </div>
                                                    <button 
                                                        onClick={() => {
                                                            const newContacts = (regConfig.organizerContacts || []).filter((_, i) => i !== idx);
                                                            setRegConfig({...regConfig, organizerContacts: newContacts});
                                                        }}
                                                        className="p-2 text-red-500 hover:bg-red-50 rounded-lg"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            ))}
                                            <button 
                                                onClick={() => {
                                                    const newContacts = [...(regConfig.organizerContacts || []), { name: '', phone: '' }];
                                                    setRegConfig({...regConfig, organizerContacts: newContacts});
                                                }}
                                                className="w-full py-3 border-2 border-dashed border-gray-200 rounded-2xl text-[10px] font-black text-gray-400 uppercase hover:border-blue-400 hover:text-blue-500 transition-all"
                                            >
                                                <Plus className="w-3 h-3 inline mr-1" /> Add Contact
                                            </button>
                                        </div>
                                    </div>

                                    <div className="bg-white p-6 rounded-[1.5rem] border border-gray-200 shadow-sm space-y-6">
                                        <div className="flex items-center justify-between">
                                            <h3 className="text-[11px] font-black text-amber-500 uppercase tracking-[0.25em] flex items-center gap-2">
                                                <ImageIcon className="w-4 h-4"/> Registration Poster (Welcome)
                                            </h3>
                                        </div>
                                        <div className="space-y-4">
                                            <div className="flex items-center justify-center border-2 border-dashed border-gray-200 rounded-2xl p-8 hover:border-amber-400 transition-all cursor-pointer relative group overflow-hidden" onClick={() => document.getElementById('regPosterInput')?.click()}>
                                                {regConfig.welcomePosterUrl ? (
                                                    <MediaImage src={regConfig.welcomePosterUrl} className="max-h-48 rounded-xl object-contain" />
                                                ) : (
                                                    <div className="text-center">
                                                        <ImageIcon className="w-8 h-8 text-gray-300 mx-auto mb-2" />
                                                        <p className="text-[9px] font-black text-gray-400 uppercase tracking-widest">Click to upload poster</p>
                                                    </div>
                                                )}
                                                <input id="regPosterInput" type="file" className="hidden" accept="image/*" onChange={async e => {
                                                    if (e.target.files?.[0]) {
                                                        const file = e.target.files[0];
                                                        const previewUrl = URL.createObjectURL(file);
                                                        setRegConfig(prev => ({ ...prev, welcomePosterUrl: previewUrl }));
                                                        try {
                                                            const url = await uploadImageOrFallback(file, id || 'general', 'reg_welcome_poster', 'REG_WELCOME_POSTER');
                                                            if (url) {
                                                                setRegConfig(prev => ({ ...prev, welcomePosterUrl: url }));
                                                                showNotification("High-resolution welcome poster uploaded!", "success");
                                                            }
                                                        } catch (err: any) {
                                                            console.warn("Poster upload notice:", err);
                                                        }
                                                    }
                                                }} />
                                            </div>
                                            <p className="text-[9px] font-bold text-gray-400 uppercase mt-2 ml-2 tracking-widest">This poster will show as a welcome screen before the registration form.</p>
                                        </div>
                                    </div>

                                    <RegistrationPopupsEditor
                                        auctionId={id}
                                        regConfig={regConfig}
                                        setRegConfig={setRegConfig}
                                    />

                                    <div className="bg-white p-6 rounded-[1.5rem] border border-gray-200 shadow-sm space-y-6">
                                        <h3 className="text-[11px] font-black text-purple-500 uppercase tracking-[0.25em] mb-2 flex items-center gap-2">
                                            <Palette className="w-4 h-4"/> Visual Identity & Theme
                                        </h3>
                                        
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-500 uppercase mb-2">Form Theme Style</label>
                                            <div className="flex flex-wrap gap-3">
                                                {[
                                                    { id: 'DEFAULT', label: 'Standard (Clean)' },
                                                    { id: 'ADVAYA', label: 'ADVAYA (Kingdom Battle)' },
                                                    { id: 'NAVY_GOLDEN', label: 'Green & White (Classic)' },
                                                    { id: 'CLASSIC_NEON', label: 'Neon Green & Black' }
                                                ].map(t => (
                                                    <button 
                                                        key={t.id}
                                                        type="button"
                                                        onClick={() => setRegConfig({...regConfig, theme: t.id as any})}
                                                        className={`flex-1 min-w-[150px] py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border-2 ${regConfig.theme === t.id ? 'bg-purple-600 border-purple-600 text-white shadow-lg shadow-purple-600/20' : 'bg-white border-gray-200 text-gray-400 hover:border-gray-300'}`}
                                                    >
                                                        {t.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-500 uppercase mb-2">Auction Logo</label>
                                                <div onClick={() => regLogoInputRef.current?.click()} className="w-full aspect-square bg-gray-50 border-2 border-dashed border-gray-200 rounded-2xl flex flex-col items-center justify-center cursor-pointer hover:bg-purple-50 transition-all overflow-hidden relative group">
                                                    {regConfig.logoUrl ? (
                                                        <MediaImage src={regConfig.logoUrl} className="h-full w-full object-contain p-2" />
                                                    ) : (
                                                        <div className="text-center">
                                                            <ImageIcon className="w-6 h-6 mx-auto mb-1 text-gray-300" />
                                                            <p className="text-[8px] font-black text-gray-400 uppercase">Logo</p>
                                                        </div>
                                                    )}
                                                    <input ref={regLogoInputRef} type="file" className="hidden" accept="image/*" onChange={(e) => handleFileUpload(e, 'REG_LOGO')} />
                                                </div>
                                            </div>
                                            <div className="sm:col-span-2">
                                                <div className="flex items-center justify-between mb-2">
                                                    <label className="block text-[10px] font-black text-gray-500 uppercase">Form Banner (Full Original Photo)</label>
                                                    {regConfig.bannerUrl && (
                                                        <button onClick={() => setRegConfig({...regConfig, bannerUrl: ''})} className="text-red-500 hover:text-red-600 text-[10px] font-bold flex items-center gap-1">
                                                            <Trash2 className="w-3 h-3"/> Remove
                                                        </button>
                                                    )}
                                                </div>
                                                <div onClick={() => regBannerInputRef.current?.click()} className="w-full min-h-[140px] aspect-[16/7] md:aspect-[21/9] bg-gray-50 border-2 border-dashed border-gray-200 rounded-2xl flex flex-col items-center justify-center cursor-pointer hover:bg-purple-50 transition-all overflow-hidden relative group p-2">
                                                    {regConfig.bannerUrl ? (
                                                        <MediaImage src={regConfig.bannerUrl} className="h-full w-full object-contain" />
                                                    ) : (
                                                        <div className="text-center p-4">
                                                            <ImageIcon className="w-8 h-8 mx-auto mb-1 text-gray-300" />
                                                            <p className="text-[9px] font-black text-gray-400 uppercase">Upload Full Form Banner</p>
                                                            <p className="text-[8px] text-gray-400 font-medium mt-1">Displays uncropped in the registration overview</p>
                                                        </div>
                                                    )}
                                                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white text-xs font-bold">CHANGE BANNER</div>
                                                    <input ref={regBannerInputRef} type="file" className="hidden" accept="image/*" onChange={(e) => handleFileUpload(e, 'REG_BANNER')} />
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Image Showcase Section */}
                                    <div className="bg-white p-6 rounded-[1.5rem] border border-gray-200 shadow-sm space-y-6">
                                        <div className="flex items-center justify-between">
                                            <h3 className="text-[11px] font-black text-blue-500 uppercase tracking-[0.25em] flex items-center gap-2">
                                                <ImageIcon className="w-4 h-4"/> Image Showcase Gallery
                                            </h3>
                                            <button 
                                                onClick={() => {
                                                    const currentShowcase = regConfig.showcaseImages || [];
                                                    setRegConfig({
                                                        ...regConfig,
                                                        showcaseImages: [...currentShowcase, { imageUrl: '', caption: '' }]
                                                    });
                                                }}
                                                className="px-4 py-2 bg-blue-50 text-blue-600 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-blue-100 transition-all flex items-center gap-2"
                                            >
                                                <Plus className="w-3 h-3" /> Add Image
                                            </button>
                                        </div>

                                        <div className="space-y-4">
                                            {(regConfig.showcaseImages || []).map((img, idx) => (
                                                <div key={`showcase-img-${idx}`} className="p-4 bg-gray-50 border border-gray-100 rounded-2xl flex gap-4 items-start relative group">
                                                    <div className="w-24 h-24 flex-shrink-0 bg-white border-2 border-dashed border-gray-200 rounded-xl overflow-hidden relative hover:bg-blue-50 transition-all cursor-pointer">
                                                        {img.imageUrl ? (
                                                            <MediaImage src={img.imageUrl} className="w-full h-full object-cover" />
                                                        ) : (
                                                            <div className="absolute inset-0 flex flex-col items-center justify-center">
                                                                <Upload className="w-4 h-4 text-gray-300 mb-1" />
                                                                <span className="text-[8px] font-black text-gray-400 uppercase">Upload</span>
                                                            </div>
                                                        )}
                                                        <input 
                                                            type="file" 
                                                            className="absolute inset-0 opacity-0 cursor-pointer" 
                                                            accept="image/*"
                                                            onChange={async e => {
                                                                if (e.target.files?.[0]) {
                                                                    const url = await uploadImageOrFallback(e.target.files[0], id || 'general', `reg_showcase_${idx}`, 'REG_BANNER');
                                                                    const updated = [...(regConfig.showcaseImages || [])];
                                                                    updated[idx].imageUrl = url;
                                                                    setRegConfig({ ...regConfig, showcaseImages: updated });
                                                                }
                                                            }}
                                                        />
                                                    </div>
                                                    <div className="flex-1 space-y-3 pt-1">
                                                        <div>
                                                            <label className="block text-[9px] font-black text-gray-400 uppercase mb-1">Image Caption</label>
                                                            <input 
                                                                className="w-full border-2 border-gray-100 rounded-lg px-3 py-2 text-[11px] font-bold text-gray-600 focus:border-blue-400 outline-none transition-all"
                                                                placeholder="Enter caption for this image..."
                                                                value={img.caption}
                                                                onChange={e => {
                                                                    const updated = [...(regConfig.showcaseImages || [])];
                                                                    updated[idx].caption = e.target.value;
                                                                    setRegConfig({ ...regConfig, showcaseImages: updated });
                                                                }}
                                                            />
                                                        </div>
                                                    </div>
                                                    <button 
                                                        onClick={() => {
                                                            const updated = (regConfig.showcaseImages || []).filter((_, i) => i !== idx);
                                                            setRegConfig({ ...regConfig, showcaseImages: updated });
                                                        }}
                                                        className="absolute -top-2 -right-2 w-6 h-6 bg-red-100 text-red-600 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow-sm hover:bg-red-200"
                                                    >
                                                        <XCircle className="w-4 h-4" />
                                                    </button>
                                                </div>
                                            ))}
                                            {(regConfig.showcaseImages || []).length === 0 && (
                                                <div className="text-center py-8 bg-gray-50/50 border-2 border-dashed border-gray-100 rounded-[1.5rem]">
                                                    <ImageIcon className="w-8 h-8 mx-auto mb-2 text-gray-200" />
                                                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest leading-relaxed">
                                                        No showcase images added yet.<br/>Add images to display a gallery on the registration page.
                                                    </p>
                                                </div>
                                            )}
                                        </div>
                                    </div>

                                    <div className="bg-slate-900 p-6 rounded-[2rem] text-white">
                                        <div className="flex items-center gap-3 mb-4">
                                            <Info className="w-5 h-5 text-blue-400"/>
                                            <span className="text-[10px] font-black uppercase tracking-widest">Quick Tip</span>
                                        </div>
                                        <p className="text-[10px] font-bold text-slate-400 leading-relaxed uppercase tracking-wide">
                                            Standard form fields are mandatory. Use custom fields for tournament-specific data like T-Shirt size or Father's Name.
                                        </p>
                                    </div>
                                </div>
                            </div>

                            <div className="p-10 bg-gray-50 border-t border-gray-100 flex justify-center">
                                <button onClick={handleSaveRegistration} className="bg-blue-600 hover:bg-blue-700 text-white font-black py-5 px-16 rounded-[1.5rem] shadow-2xl shadow-blue-600/30 text-sm uppercase tracking-widest flex items-center gap-3 transition-all active:scale-95 group">
                                    <Save className="w-5 h-5 group-hover:rotate-12 transition-transform" /> Save Settings
                                </button>
                            </div>
                        </div>
                    </div>
                )}
                
                {activeTab === 'REQUESTS' && (
                    !registrationsLoaded ? (
                        <TabLoader message="Loading Player Registrations from database..." isDark={isDark} />
                    ) : (
                        <div className="space-y-6 animate-fade-in">
                        <div className="flex flex-col lg:flex-row gap-4 mb-8 px-2">
                             <div className="relative flex-1 group">
                                 <Search className="absolute left-6 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400 group-focus-within:text-blue-600 transition-all" />
                                 <input 
                                     placeholder="Search by name or mobile..." 
                                     className="w-full bg-white border-2 border-gray-100 rounded-[2rem] py-5 pl-16 pr-6 text-sm font-bold outline-none focus:border-blue-400 transition-all shadow-sm" 
                                     value={regSearchQuery} 
                                     onChange={e => setRegSearchQuery(e.target.value)} 
                                 />
                             </div>
                             <div className="p-1.5 bg-gray-50 rounded-[2rem] border-2 border-gray-100 flex gap-1 overflow-x-auto no-scrollbar">
                                 {['ALL', 'PENDING', 'APPROVED', 'REJECTED'].map(status => (
                                     <button
                                         key={status}
                                         onClick={() => setRegStatusFilter(status as any)}
                                         className={`px-8 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${
                                             regStatusFilter === status 
                                             ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/20' 
                                             : 'text-gray-400 hover:text-gray-600 hover:bg-white'
                                         }`}
                                     >
                                         {status}
                                     </button>
                                 ))}
                             </div>
                        </div>

                        {/* Auto Approval Control Card */}
                        {(() => {
                            const paidPendingCount = registrations.filter(
                                (r) => r.status === 'PENDING' && (r.paymentStatus === 'PAID' || r.paymentStatus === 'COMPLETED')
                            ).length;
                            return (
                                <div className="bg-white p-5 rounded-[2rem] border-2 border-gray-100 shadow-sm flex flex-col lg:flex-row items-center justify-between gap-4 px-6">
                                    <div className="flex items-center gap-4">
                                        <div className="p-3 bg-blue-50 text-blue-600 rounded-2xl shrink-0">
                                            <Zap className="w-5 h-5 text-blue-600" />
                                        </div>
                                        <div className="text-center sm:text-left">
                                            <h3 className="text-xs font-black uppercase text-gray-800 tracking-wider">Auto Approve All Payment-Received Players</h3>
                                            <p className="text-[10px] font-bold text-gray-500 mt-1 leading-normal">
                                                When enabled, every player whose payment is received (existing &amp; incoming) is automatically approved to the Player Pool. Unpaid Drafts stay in Pending.
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap items-center justify-center gap-3 shrink-0">
                                        {paidPendingCount > 0 && (
                                            <button
                                                type="button"
                                                onClick={handleApproveAllPaid}
                                                disabled={isApprovingAllPaid}
                                                className="px-4 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-wider bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white shadow-sm flex items-center gap-1.5 transition-all active:scale-95 whitespace-nowrap"
                                            >
                                                {isApprovingAllPaid ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}
                                                <span>{isApprovingAllPaid ? 'Approving...' : `Approve All Paid (${paidPendingCount})`}</span>
                                            </button>
                                        )}
                                        <label className="relative inline-flex items-center cursor-pointer select-none">
                                            <input 
                                                type="checkbox" 
                                                className="sr-only peer"
                                                checked={regConfig?.autoApprove || false}
                                                onChange={e => handleToggleAutoApprove(e.target.checked)}
                                            />
                                            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                                        </label>
                                    </div>
                                </div>
                            );
                        })()}

                        {/* Registration Export Hub (Styled Excel with SL No., Yellow Bold Header & Borders + A4 PDF) */}
                        <RegistrationExportHub
                            registrations={registrations}
                            filteredRegistrations={filteredRegistrations}
                            players={players}
                            selectedRegIds={selectedRegIds}
                            customFields={regConfig.customFields || []}
                            categories={categories}
                            auctionTitle={auction?.title || 'Tournament'}
                            auctionLogoUrl={auction?.logoUrl}
                            systemBranding={systemBranding}
                            isDark={isDark}
                            onNotify={showNotification}
                            onSelectAllVisible={handleSelectAllVisibleRegs}
                            onClearSelection={handleClearRegSelection}
                        />

                        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 mb-4 px-2">
                             <div className="flex flex-wrap items-center gap-3">
                                 <h2 className="text-xl font-black text-gray-800 uppercase tracking-tighter">Registration Queue ({filteredRegistrations.length})</h2>
                                 {filteredRegistrations.length > 0 && (
                                     <button
                                         type="button"
                                         onClick={handleSelectAllVisibleRegs}
                                         className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border flex items-center gap-1.5 transition-all ${
                                             filteredRegistrations.every(r => selectedRegIds.includes(String(r.id)))
                                                 ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                                                 : 'bg-white border-gray-200 text-gray-600 hover:border-blue-400 hover:text-blue-600'
                                         }`}
                                         title="Select or deselect all visible registrations for export"
                                     >
                                         {filteredRegistrations.every(r => selectedRegIds.includes(String(r.id))) ? (
                                             <CheckSquare className="w-3.5 h-3.5" />
                                         ) : (
                                             <Square className="w-3.5 h-3.5" />
                                         )}
                                         {filteredRegistrations.every(r => selectedRegIds.includes(String(r.id))) ? 'Deselect All' : 'Select All'}
                                     </button>
                                 )}
                                 {selectedRegIds.length > 0 && (
                                     <button
                                         type="button"
                                         onClick={handleClearRegSelection}
                                         className="px-2.5 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider text-red-600 bg-red-50 border border-red-200 hover:bg-red-100 flex items-center gap-1 transition-all"
                                     >
                                         <X className="w-3 h-3" /> Clear ({selectedRegIds.length})
                                     </button>
                                 )}
                             </div>
                             <div className="flex flex-wrap items-center gap-2">
                                 {(() => {
                                     const paidPendingCount = registrations.filter(
                                         (r) => r.status === 'PENDING' && (r.paymentStatus === 'PAID' || r.paymentStatus === 'COMPLETED')
                                     ).length;
                                     if (paidPendingCount === 0) return null;
                                     return (
                                         <button
                                             onClick={handleApproveAllPaid}
                                             disabled={isApprovingAllPaid}
                                             className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white px-5 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-wider flex items-center gap-2 shadow-md shadow-indigo-500/20 transition-all hover:scale-105 active:scale-95 w-fit"
                                             title="Approve all pending registrations whose payment is received and add them to the player pool"
                                         >
                                             <UserCheck className="w-4 h-4" />
                                             {isApprovingAllPaid ? 'Approving Paid...' : `Approve All Paid (${paidPendingCount})`}
                                         </button>
                                     );
                                 })()}
                                 <button 
                                     onClick={handleBulkReconcile}
                                     disabled={isBulkReconciling}
                                     className="bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-5 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-wider flex items-center gap-2 shadow-md shadow-emerald-500/20 transition-all hover:scale-105 active:scale-95 w-fit"
                                     title="Check Razorpay for any completed UPI payments that closed before returning to the website"
                                 >
                                     <RefreshCw className={`w-4 h-4 ${isBulkReconciling ? 'animate-spin' : ''}`} />
                                     {isBulkReconciling ? 'Reconciling...' : 'Reconcile Razorpay Payments'}
                                 </button>
                                 <button 
                                     onClick={() => navigate(`/auction/${id}/register?mode=admin`)}
                                     className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-2xl text-[10px] font-black uppercase tracking-wider flex items-center gap-2 shadow-md shadow-blue-500/20 transition-all hover:scale-105 active:scale-95 w-fit"
                                     title="Open full registration form to add player manually with all details and without payment"
                                 >
                                     <UserPlus className="w-4 h-4" /> Add Player (No Payment)
                                 </button>
                             </div>
                        </div>
                        {filteredRegistrations.length === 0 ? (
                            <div className="p-32 text-center text-gray-400 bg-white rounded-[3rem] border-2 border-dashed border-gray-200 flex flex-col items-center">
                                <UserX className="w-12 h-12 mb-4 opacity-20"/>
                                <p className="font-black uppercase tracking-[0.2em] text-xs">No registrations found</p>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 gap-4">
                                {filteredRegistrations.map(reg => {
                                    const approvedPlayer = reg.status === 'APPROVED' ? (
                                        players.find(p => p.registrationId && String(p.registrationId) === String(reg.id)) ||
                                        players.find(p => String(p.id) === String(reg.id)) ||
                                        players.find(p => p.name === reg.fullName)
                                    ) : null;
                                    const roleToDisplay = approvedPlayer?.role || approvedPlayer?.speciality || reg.playerType;
                                    const categoryToDisplay = approvedPlayer?.category || 'Standard';
                                    const isRegSelected = selectedRegIds.includes(String(reg.id));
                                    const isPaymentReceived = reg.paymentStatus === 'PAID' || reg.paymentStatus === 'COMPLETED';
                                    const isDraftReg = !isPaymentReceived && Boolean(reg.isDraft || reg.paymentStatus === 'PENDING_PAYMENT' || reg.paymentStatus === 'FAILED');
                                    const paidAmountDisplay = reg.amountPaid || reg.finalFeePaid || reg.amountExpected || 0;

                                    return (
                                        <div key={reg.id} className={`p-6 rounded-[1.5rem] border shadow-sm flex flex-col md:flex-row justify-between items-center gap-6 hover:shadow-md transition-all ${isRegSelected ? 'bg-blue-50/40 border-blue-400 ring-2 ring-blue-500/15' : 'bg-white border-gray-200'}`}>
                                        <div className="flex items-center gap-4 sm:gap-5">
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    toggleSelectReg(String(reg.id));
                                                }}
                                                className="p-1.5 rounded-lg hover:bg-blue-50 transition-colors shrink-0 cursor-pointer"
                                                title={isRegSelected ? "Deselect registration" : "Select registration for export"}
                                            >
                                                {isRegSelected ? (
                                                    <CheckSquare className="w-5 h-5 text-blue-600" />
                                                ) : (
                                                    <Square className="w-5 h-5 text-gray-300 hover:text-blue-400" />
                                                )}
                                            </button>
                                            <div className="w-16 h-16 rounded-2xl overflow-hidden shadow-lg border-2 border-gray-50 flex items-center justify-center bg-gray-50 cursor-pointer group/pic relative shrink-0"
                                                 onClick={() => setOverlayImage({ url: reg.profilePic, title: reg.fullName, type: 'REGISTRATION', id: reg.id, field: 'profilePic' })}
                                            >
                                                {reg.profilePic ? (
                                                    <MediaImage
                                                        src={reg.profilePic}
                                                        fallbackElement={<User className="w-8 h-8 text-gray-300" />}
                                                        className="w-full h-full object-cover"
                                                        alt={reg.fullName}
                                                        referrerPolicy="no-referrer"
                                                    />
                                                ) : (
                                                    <User className="w-8 h-8 text-gray-300" />
                                                )}
                                                <div className="absolute inset-0 bg-black/20 opacity-0 group-hover/pic:opacity-100 transition-opacity flex items-center justify-center">
                                                    <Maximize2 className="w-4 h-4 text-white" />
                                                </div>
                                            </div>
                                            <div>
                                                <div className="flex flex-wrap items-center gap-2 mb-1">
                                                    <div className="flex items-center gap-1.5 bg-gray-100/50 rounded-lg px-2 py-1">
                                                        <Hash className="w-3 h-3 text-gray-400" />
                                                        <input 
                                                            type="number" 
                                                            className="w-10 bg-transparent border-none outline-none text-xs font-black text-blue-600 p-0 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                                            value={reg.playerNumber || ''}
                                                            placeholder="#"
                                                            onBlur={(e) => handleUpdatePlayerNumber(reg.id, e.target.value)}
                                                            onChange={(e) => {
                                                                const val = e.target.value;
                                                                setRegistrations(prev => prev.map(r => r.id === reg.id ? { ...r, playerNumber: parseInt(val) || undefined } : r));
                                                            }}
                                                        />
                                                    </div>
                                                    <p className="text-lg font-black text-gray-800 uppercase leading-none">{reg.fullName}</p>
                                                    {reg.isCaptain && (
                                                        <span className="bg-amber-100 text-amber-600 px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest border border-amber-200 flex items-center gap-1">
                                                            <ShieldCheck className="w-3 h-3" /> Captain 🧑‍✈️
                                                        </span>
                                                    )}
                                                    {reg.teamCode && (
                                                        <span className="bg-blue-50 text-blue-600 px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest border border-blue-100 flex items-center gap-1">
                                                            <Users className="w-3 h-3" /> Team Player 🏏
                                                        </span>
                                                    )}
                                                    {reg.status === 'APPROVED' && (
                                                        <span className="bg-purple-50 text-purple-600 px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-widest border border-purple-100">
                                                            {categoryToDisplay}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest">{roleToDisplay} • {reg.mobile}</p>
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            {/* Payment & Draft Status Badges */}
                                            {isPaymentReceived && (
                                                <div className="px-3 py-1.5 rounded-full text-[9px] font-black uppercase tracking-widest bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1.5 tabular-nums">
                                                    <Check className="w-3 h-3 shrink-0" />
                                                    <span>Payment Received{paidAmountDisplay ? ` · ₹${paidAmountDisplay}` : ''}</span>
                                                </div>
                                            )}
                                            {isDraftReg && (
                                                <div
                                                    className={`px-3 py-1.5 rounded-full text-[9px] font-black uppercase tracking-widest border flex items-center gap-1.5 ${
                                                        reg.paymentStatus === 'FAILED'
                                                            ? 'bg-red-50 text-red-700 border-red-200'
                                                            : 'bg-amber-50 text-amber-700 border-amber-200'
                                                    }`}
                                                    title={reg.lastPaymentError || 'Player submitted form details without completing payment'}
                                                >
                                                    <FileText className="w-3 h-3 shrink-0" />
                                                    <span>{reg.paymentStatus === 'FAILED' ? 'Draft · Payment Failed' : 'Draft · Payment Pending'}</span>
                                                </div>
                                            )}
                                            {(reg.paymentStatus === 'FREE' || reg.paymentStatus === 'ADMIN_EXEMPT') && (
                                                <div className="px-3 py-1.5 rounded-full text-[9px] font-black uppercase tracking-widest bg-blue-50 text-blue-600 border border-blue-200 flex items-center gap-1">
                                                    {reg.paymentStatus === 'ADMIN_EXEMPT' ? 'Admin Exempt' : 'Free'}
                                                </div>
                                            )}

                                            {/* Individual Reconcile & Quick Mark Paid Buttons */}
                                            {!isPaymentReceived && reg.paymentStatus !== 'FREE' && reg.paymentStatus !== 'ADMIN_EXEMPT' && (
                                                <div className="flex items-center gap-1.5">
                                                    <button
                                                        onClick={() => handleReconcilePayment(reg.id, reg.razorpayOrderId, reg.razorpayPaymentId)}
                                                        disabled={reconcilingId === reg.id}
                                                        className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 text-emerald-700 border border-emerald-300 rounded-xl transition-all flex items-center gap-1 text-[9px] font-black uppercase tracking-wider"
                                                        title="Check Razorpay for payment capture"
                                                    >
                                                        <RefreshCw className={`w-3 h-3 ${reconcilingId === reg.id ? 'animate-spin' : ''}`} />
                                                        <span>{reconcilingId === reg.id ? 'Checking...' : 'Reconcile'}</span>
                                                    </button>
                                                    <button
                                                        onClick={() => {
                                                            const fee = reg.finalFeePaid || reg.amountExpected || regConfig.fee || 0;
                                                            setConfirmAction({
                                                                title: "Mark Payment as Received?",
                                                                message: `Confirm that payment of ₹${fee} has been received for ${reg.fullName}? This will mark their status as Payment Received and clear the Draft badge.`,
                                                                onConfirm: async () => {
                                                                    try {
                                                                        await db.collection('auctions').doc(id!).collection('registrations').doc(reg.id).update({
                                                                            paymentStatus: 'PAID',
                                                                            isDraft: false,
                                                                            amountPaid: fee,
                                                                            finalFeePaid: fee,
                                                                            paymentVerifiedAt: Date.now(),
                                                                            paymentVerifiedVia: 'ADMIN_MANUAL',
                                                                            verifiedManuallyByAdmin: true,
                                                                            lastPaymentError: ''
                                                                        });
                                                                        showNotification(`Payment for ${reg.fullName} marked as Payment Received!`, "success");
                                                                    } catch (err: any) {
                                                                        showNotification("Update failed: " + err.message, "error");
                                                                    }
                                                                    setConfirmAction(null);
                                                                }
                                                            });
                                                        }}
                                                        className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl transition-all flex items-center gap-1 text-[9px] font-black uppercase tracking-wider"
                                                        title="Directly mark payment as received"
                                                    >
                                                        <Check className="w-3 h-3" />
                                                        <span>Mark Paid</span>
                                                    </button>
                                                </div>
                                            )}

                                            <div className={`px-4 py-1.5 rounded-full text-[9px] font-black uppercase tracking-widest border-2 ${reg.status === 'PENDING' ? 'bg-yellow-50 text-yellow-600 border-yellow-200' : reg.status === 'APPROVED' ? 'bg-green-50 text-green-600 border-green-200' : 'bg-red-50 text-red-600 border-red-200'}`}>{reg.status}</div>
                                            <button 
                                                onClick={() => {
                                                    setSelectedReg(reg);
                                                    setShowRegModal(true);
                                                }}
                                                className="p-2.5 bg-gray-100 hover:bg-blue-50 text-gray-400 hover:text-blue-600 rounded-xl transition-all"
                                                title="View Info"
                                            >
                                                <Info className="w-4 h-4"/>
                                            </button>
                                            <button 
                                                onClick={() => setExpandedRegId(expandedRegId === reg.id ? null : reg.id)}
                                                className={`p-2.5 rounded-xl transition-all ${expandedRegId === reg.id ? 'bg-blue-600 text-white shadow-lg shadow-blue-200' : 'bg-gray-100 hover:bg-blue-50 text-gray-400 hover:text-blue-600'}`}
                                                title="View Details"
                                            >
                                                <Eye className="w-4 h-4"/>
                                            </button>
                                            <button onClick={() => handleDelete('REGISTRATION', reg.id)} className="p-2.5 bg-gray-100 hover:bg-red-50 text-gray-400 hover:text-red-500 rounded-xl transition-all"><Trash2 className="w-4 h-4"/></button>
                                            
                                            {reg.status === 'PENDING' ? (
                                                <button 
                                                    onClick={() => handleApproveAndAdd(reg)} 
                                                    className="bg-blue-600 hover:bg-blue-700 text-white font-black px-6 py-2.5 rounded-xl text-[10px] uppercase tracking-widest shadow-lg"
                                                >
                                                    Approve & Add
                                                </button>
                                            ) : (
                                                <button 
                                                    onClick={() => handleRevertToPending(reg.id)} 
                                                    className="bg-gray-100 hover:bg-gray-200 text-gray-600 font-black px-6 py-2.5 rounded-xl text-[10px] uppercase tracking-widest border border-gray-200"
                                                >
                                                    Revert
                                                </button>
                                            )}
                                        </div>

                                        {expandedRegId === reg.id && (
                                            <div className="mt-6 pt-6 border-t border-gray-100 animate-fade-in">
                                                <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                                                    <div>
                                                        <p className="text-[8px] font-black text-gray-400 uppercase tracking-widest mb-1">Mobile</p>
                                                        <p className="text-xs font-bold text-gray-700">{reg.mobile}</p>
                                                    </div>
                                                    <div>
                                                        <p className="text-[8px] font-black text-gray-400 uppercase tracking-widest mb-1">DOB</p>
                                                        <p className="text-xs font-bold text-gray-700">{reg.dob}</p>
                                                    </div>
                                                    <div>
                                                        <p className="text-[8px] font-black text-gray-400 uppercase tracking-widest mb-1">Gender</p>
                                                        <p className="text-xs font-bold text-gray-700">{reg.gender}</p>
                                                    </div>
                                                    <div>
                                                        <p className="text-[8px] font-black text-gray-400 uppercase tracking-widest mb-1">Role</p>
                                                        <p className="text-xs font-bold text-gray-700">{roleToDisplay}</p>
                                                    </div>
                                                    {(reg.jerseyName || reg.jerseyNumber || reg.jerseySize) && (
                                                        <>
                                                            <div>
                                                                <p className="text-[8px] font-black text-amber-500 uppercase tracking-widest mb-1">Jersey Name</p>
                                                                <p className="text-xs font-bold text-gray-700">{reg.jerseyName || 'N/A'}</p>
                                                            </div>
                                                            <div>
                                                                <p className="text-[8px] font-black text-amber-500 uppercase tracking-widest mb-1">Jersey Number</p>
                                                                <p className="text-xs font-bold text-gray-700">{reg.jerseyNumber ?? 'N/A'}</p>
                                                            </div>
                                                            <div>
                                                                <p className="text-[8px] font-black text-amber-500 uppercase tracking-widest mb-1">Jersey Size</p>
                                                                <p className="text-xs font-bold text-gray-700">{reg.jerseySize || 'N/A'}</p>
                                                            </div>
                                                        </>
                                                    )}
                                                    {regConfig.customFields.map((f, fIdx) => (
                                                        <div key={`${f.id || 'field'}-${fIdx}`}>
                                                            <p className="text-[8px] font-black text-gray-400 uppercase tracking-widest mb-1">{f.label}</p>
                                                            <p className="text-xs font-bold text-gray-700">{reg[f.id] || 'N/A'}</p>
                                                        </div>
                                                    ))}
                                                </div>

                                                {/* Payment Details Section */}
                                                {(reg.razorpayOrderId || reg.razorpayPaymentId || reg.paymentStatus) && (
                                                    <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 mt-4 mb-4">
                                                        <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest mb-3 flex items-center gap-1.5">
                                                            <CreditCard className="w-3.5 h-3.5 text-blue-600" />
                                                            Payment &amp; Transaction Details
                                                        </p>
                                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                                                            <div className="bg-white p-3 rounded-xl border border-slate-100">
                                                                <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest mb-1">Payment Status</p>
                                                                <p className="font-bold text-slate-800 uppercase">{reg.paymentStatus || 'PENDING'}</p>
                                                            </div>
                                                            <div className="bg-white p-3 rounded-xl border border-slate-100">
                                                                <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest mb-1">Razorpay Order ID</p>
                                                                <p className="font-mono font-bold text-slate-800 truncate" title={reg.razorpayOrderId || 'N/A'}>{reg.razorpayOrderId || 'N/A'}</p>
                                                            </div>
                                                            <div className="bg-white p-3 rounded-xl border border-slate-100">
                                                                <p className="text-[8px] font-black text-slate-400 uppercase tracking-widest mb-1">Razorpay Payment ID</p>
                                                                <p className="font-mono font-bold text-slate-800 truncate" title={reg.razorpayPaymentId || 'Pending'}>{reg.razorpayPaymentId || 'Pending'}</p>
                                                            </div>
                                                        </div>
                                                        {reg.paymentVerifiedAt && (
                                                            <p className="text-[8px] font-bold text-emerald-600 uppercase tracking-wider mt-2.5">
                                                                Verified on {new Date(reg.paymentVerifiedAt).toLocaleString()}
                                                            </p>
                                                        )}
                                                    </div>
                                                )}

                                                {reg.paymentScreenshot && (
                                                    <div className="mt-6">
                                                        <p className="text-[8px] font-black text-gray-400 uppercase tracking-widest mb-3">Payment Proof Document</p>
                                                        <div className="relative group/img inline-block cursor-pointer"
                                                             onClick={() => setOverlayImage({ url: reg.paymentScreenshot, title: reg.fullName, type: 'REGISTRATION', id: reg.id, field: 'paymentScreenshot' })}
                                                        >
                                                            <MediaImage src={reg.paymentScreenshot} className="max-w-md rounded-2xl border-4 border-white shadow-xl" referrerPolicy="no-referrer" />
                                                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/img:opacity-100 transition-opacity flex items-center justify-center rounded-2xl">
                                                                <Eye className="text-white w-8 h-8" />
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    );
                                })}
                            </div>
                        )}
                </div>
                )
            )}

                {(activeTab === 'CATEGORIES' || activeTab === 'ROLES' || activeTab === 'SPONSORS') && (
                    !(activeTab === 'CATEGORIES' ? categoriesLoaded : activeTab === 'ROLES' ? rolesLoaded : sponsorsLoaded) ? (
                        <TabLoader message={`Loading ${activeTab.toLowerCase()} list...`} isDark={isDark} />
                    ) : (
                        <div className="space-y-6 animate-fade-in">
                        <div className="flex justify-between items-center">
                            <label className={`font-black uppercase text-sm ${isDark ? 'text-white' : 'text-gray-800'}`}>Manage {activeTab}</label>
                            <div className="flex gap-2">
                                {activeTab === 'CATEGORIES' && (
                                    <button 
                                        onClick={() => navigate(`/admin/auction/${id}/arrangement`)} 
                                        className={`px-4 py-2 rounded-xl text-[9px] font-black uppercase flex items-center gap-2 border shadow-sm transition-all ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                                    >
                                        <LayoutGrid className="w-3.5 h-3.5"/> Board
                                    </button>
                                )}
                                <button onClick={() => {
                                    setModalType(activeTab === 'CATEGORIES' ? 'CATEGORY' : activeTab === 'ROLES' ? 'ROLE' : 'SPONSOR');
                                    setEditItem({});
                                    setShowModal(true);
                                }} className={`px-4 py-2 rounded-xl text-[9px] font-black uppercase flex items-center gap-2 border shadow-sm transition-all ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700' : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                                    <Plus className="w-3.5 h-3.5"/> Add
                                </button>
                            </div>
                        </div>

                        {/* Mobile-First Card View (Hidden on MD+) */}
                        <div className="md:hidden space-y-4 px-1">
                            {(activeTab === 'CATEGORIES' ? categories : activeTab === 'ROLES' ? roles : sponsors).map((item: any) => (
                                <div key={`mob-item-${item.id}`} className={`p-4 rounded-2xl border ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200 shadow-sm'}`}>
                                    <div className="flex items-center gap-4 mb-4">
                                        <div className={`w-12 h-12 rounded-xl flex items-center justify-center border overflow-hidden ${isDark ? 'bg-zinc-950 border-zinc-800' : 'bg-gray-100 border-gray-100'}`}>
                                            {item.imageUrl || item.photoUrl || item.logoUrl ? (
                                                <MediaImage src={item.imageUrl || item.photoUrl || item.logoUrl} className="w-full h-full object-contain" referrerPolicy="no-referrer" />
                                            ) : (
                                                <Layers className={`w-6 h-6 ${isDark ? 'text-zinc-700' : 'text-gray-300'}`}/>
                                            )}
                                        </div>
                                        <div className="flex-1">
                                            <h4 className={`font-black uppercase text-base ${isDark ? 'text-white' : 'text-gray-800'}`}>{item.name}</h4>
                                            {activeTab === 'CATEGORIES' && (
                                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-0.5">
                                                    ₹{item.basePrice || 0} • {item.minPerTeam || 0}-{item.maxPerTeam || 0} Per Team
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    
                                    <div className="flex items-center justify-between pt-4 border-t border-gray-100/10">
                                        <div className="flex gap-2">
                                            {activeTab === 'CATEGORIES' && (
                                                <button 
                                                    onClick={() => setExpandedCategory(expandedCategory === item.id ? null : item.id)}
                                                    className={`px-3 py-2 rounded-lg text-[9px] font-black uppercase tracking-widest flex items-center gap-2 ${isDark ? 'bg-zinc-800 text-blue-400' : 'bg-blue-50 text-blue-600'}`}
                                                >
                                                    {expandedCategory === item.id ? 'Hide' : 'Assign'}
                                                </button>
                                            )}
                                        </div>
                                        <div className="flex gap-1">
                                            <button onClick={() => {
                                                setModalType(activeTab === 'CATEGORIES' ? 'CATEGORY' : activeTab === 'ROLES' ? 'ROLE' : 'SPONSOR');
                                                setEditItem(item);
                                                setPreviewImage(item.imageUrl || item.photoUrl || item.logoUrl || '');
                                                setShowModal(true);
                                            }} className={`p-3 rounded-xl border ${isDark ? 'bg-zinc-800 border-zinc-700 text-accent' : 'bg-gray-50 border-gray-100 text-blue-500'}`}><Edit className="w-4 h-4"/></button>
                                            <button onClick={() => handleDelete(activeTab === 'CATEGORIES' ? 'CATEGORIE' : activeTab.slice(0, -1), item.id)} className={`p-3 rounded-xl border ${isDark ? 'bg-zinc-900 border-red-900/30 text-red-500' : 'bg-red-50 border-red-100 text-red-400'}`}><Trash2 className="w-4 h-4"/></button>
                                        </div>
                                    </div>

                                    {activeTab === 'CATEGORIES' && expandedCategory === item.id && (
                                        <div className="mt-4 pt-4 border-t border-gray-100/10 space-y-4">
                                            <div className="relative">
                                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                                                <input 
                                                    type="text"
                                                    placeholder="Search to assign..."
                                                    value={assignSearch}
                                                    onChange={(e) => setAssignSearch(e.target.value)}
                                                    className={`w-full pl-10 pr-4 py-3 rounded-xl border text-xs font-bold outline-none ${isDark ? 'bg-zinc-950 border-zinc-800 text-white' : 'bg-gray-50 border-gray-100'}`}
                                                />
                                            </div>
                                            
                                            <div className="grid grid-cols-2 gap-2">
                                                {players.filter(p => p.category === item.name).map(player => (
                                                    <div key={`mob-player-${player.id}`} className={`flex items-center gap-2 p-2 rounded-lg border ${isDark ? 'bg-zinc-950 border-zinc-800' : 'bg-gray-50 border-gray-100'}`}>
                                                        <div className="w-6 h-6 rounded-md overflow-hidden bg-gray-200">
                                                            {player.photoUrl && <MediaImage src={player.photoUrl} className="w-full h-full object-cover" />}
                                                        </div>
                                                        <p className="text-[9px] font-black uppercase truncate flex-1">{player.name}</p>
                                                        <button onClick={() => handleRemovePlayerFromCategory(player.id)} className="text-red-500"><Trash2 className="w-3 h-3"/></button>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>

                        {/* Desktop Table View (MD+) */}
                        <div className={`hidden md:block rounded-[2rem] border shadow-sm overflow-hidden ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200'}`}>
                            <div className="overflow-x-auto custom-scrollbar">
                                <table className="w-full text-left">
                                    <thead className={`border-b ${isDark ? 'bg-zinc-950/50 border-zinc-800' : 'bg-gray-50 border-gray-100'}`}>
                                        <tr>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Category Name</th>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Base Price</th>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Per Team</th>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Assigned</th>
                                            <th className="px-6 py-4 text-right"></th>
                                        </tr>
                                    </thead>
                                    <tbody className={`divide-y ${isDark ? 'divide-zinc-800' : 'divide-gray-100'}`}>
                                        {(activeTab === 'CATEGORIES' ? categories : activeTab === 'ROLES' ? roles : sponsors).map((item: any) => (
                                            <React.Fragment key={`desk-item-${item.id}`}>
                                                <tr 
                                                    onClick={() => {
                                                        if (activeTab === 'CATEGORIES') {
                                                            setExpandedCategory(expandedCategory === item.id ? null : item.id);
                                                        }
                                                    }}
                                                    className={`transition-colors group cursor-pointer ${isDark ? 'hover:bg-zinc-800/50' : 'hover:bg-gray-50'} ${expandedCategory === item.id ? (isDark ? 'bg-zinc-800/30' : 'bg-gray-50') : ''}`}
                                                >
                                                    <td className="px-6 py-4">
                                                        <div className="flex items-center gap-3">
                                                            <div className={`w-10 h-10 rounded-xl flex items-center justify-center border overflow-hidden ${isDark ? 'bg-zinc-950 border-zinc-800' : 'bg-gray-100 border-gray-100'}`}>
                                                                {item.imageUrl || item.photoUrl || item.logoUrl ? (
                                                                    <MediaImage src={item.imageUrl || item.photoUrl || item.logoUrl} className="w-full h-full object-contain" referrerPolicy="no-referrer" />
                                                                ) : (
                                                                    <Layers className={`w-5 h-5 ${isDark ? 'text-zinc-700' : 'text-gray-300'}`}/>
                                                                )}
                                                            </div>
                                                            <div className="flex items-center gap-2">
                                                                <span className={`font-black uppercase text-sm ${isDark ? 'text-white' : 'text-gray-800'}`}>{item.name}</span>
                                                                {activeTab === 'CATEGORIES' && (
                                                                    <ChevronDown className={`w-4 h-4 transition-transform ${isDark ? 'text-zinc-600' : 'text-gray-400'} ${expandedCategory === item.id ? 'rotate-180' : ''}`} />
                                                                )}
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className={`px-6 py-4 font-mono font-black text-sm ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>
                                                        {activeTab === 'CATEGORIES' ? `₹${item.basePrice || 0}` : '-'}
                                                    </td>
                                                    <td className={`px-6 py-4 text-xs font-bold ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                                                        {activeTab === 'CATEGORIES' ? `${item.minPerTeam || 0}-${item.maxPerTeam || 0}` : '-'}
                                                    </td>
                                                    <td className="px-6 py-4">
                                                        <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${isDark ? 'bg-accent/10 text-accent' : 'bg-blue-50 text-blue-600'}`}>
                                                            {activeTab === 'CATEGORIES' ? players.filter(p => p.category === item.name).length : '-'}
                                                        </span>
                                                    </td>
                                                    <td className="px-6 py-4 text-right">
                                                        <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity" onClick={e => e.stopPropagation()}>
                                                            {activeTab === 'CATEGORIES' && (
                                                                <button 
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        setExpandedCategory(expandedCategory === item.id ? null : item.id);
                                                                    }}
                                                                    className={`p-2 rounded-lg transition-colors flex items-center gap-1.5 ${isDark ? 'bg-zinc-800 text-blue-400 hover:bg-blue-400/10' : 'bg-blue-50 text-blue-600 hover:bg-blue-100'}`}
                                                                >
                                                                    <UserPlus className="w-4 h-4"/>
                                                                    <span className="text-[9px] font-black uppercase">Assign</span>
                                                                </button>
                                                            )}
                                                            <button onClick={() => {
                                                                setModalType(activeTab === 'CATEGORIES' ? 'CATEGORY' : activeTab === 'ROLES' ? 'ROLE' : 'SPONSOR');
                                                                setEditItem(item);
                                                                setPreviewImage(item.imageUrl || item.photoUrl || item.logoUrl || '');
                                                                setShowModal(true);
                                                            }} className={`p-2 rounded-lg transition-colors ${isDark ? 'text-accent hover:bg-accent/10' : 'text-blue-500 hover:bg-blue-50'}`}><Edit className="w-4 h-4"/></button>
                                                            <button onClick={() => handleDelete(activeTab === 'CATEGORIES' ? 'CATEGORIE' : activeTab.slice(0, -1), item.id)} className={`p-2 rounded-lg transition-colors ${isDark ? 'text-red-400 hover:bg-red-400/10' : 'text-red-400 hover:bg-red-50'}`}><Trash2 className="w-4 h-4"/></button>
                                                        </div>
                                                    </td>
                                                </tr>
                                                {activeTab === 'CATEGORIES' && expandedCategory === item.id && (
                                                    <tr>
                                                        <td colSpan={6} className={`px-6 py-4 ${isDark ? 'bg-zinc-950/50' : 'bg-gray-50/50'}`}>
                                                            {/* Assign Player Inline Search */}
                                                            <div className="mb-6 max-w-md">
                                                                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-3 flex items-center gap-2">
                                                                    <UserPlus className="w-3 h-3 text-blue-500" /> Assign New Player to {item.name}
                                                                </p>
                                                                <div className="relative">
                                                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                                                                    <input 
                                                                        type="text"
                                                                        placeholder="Search by name to assign..."
                                                                        value={assignSearch}
                                                                        onChange={(e) => setAssignSearch(e.target.value)}
                                                                        className={`w-full pl-10 pr-4 py-3 rounded-2xl border text-xs font-bold transition-all outline-none ${isDark ? 'bg-zinc-900 border-zinc-800 text-white focus:border-blue-500/50 shadow-inner' : 'bg-white border-gray-100 text-gray-800 focus:border-blue-500/50 shadow-sm'}`}
                                                                    />
                                                                    {assignSearch && (
                                                                        <div className={`mt-2 rounded-2xl border ${isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-gray-50 border-gray-100 shadow-inner'} max-h-60 overflow-y-auto custom-scrollbar`}>
                                                                            {players.filter(p => !p.category || p.category === 'Standard').filter(p => p.name.toLowerCase().includes(assignSearch.toLowerCase())).length > 0 ? (
                                                                                players.filter(p => !p.category || p.category === 'Standard').filter(p => p.name.toLowerCase().includes(assignSearch.toLowerCase())).map(p => (
                                                                                    <div 
                                                                                        key={`desk-assign-player-${p.id}`}
                                                                                        onClick={() => handleAssignPlayerToCategory(p.id, item.name)}
                                                                                        className={`flex items-center gap-3 p-3 cursor-pointer transition-colors border-b last:border-0 ${isDark ? 'hover:bg-zinc-800/50 border-zinc-800' : 'hover:bg-white border-gray-100'}`}
                                                                                    >
                                                                                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center overflow-hidden border ${isDark ? 'bg-zinc-950 border-zinc-800' : 'bg-gray-100 border-gray-200'}`}>
                                                                                             {p.photoUrl ? <MediaImage src={p.photoUrl} className="w-full h-full object-cover" /> : <User className="w-4 h-4 text-gray-400" />}
                                                                                        </div>
                                                                                        <div className="flex-1">
                                                                                            <p className={`text-[11px] font-black uppercase ${isDark ? 'text-zinc-100' : 'text-gray-800'}`}>{p.name}</p>
                                                                                            <p className={`text-[9px] font-bold text-gray-500`}>{p.role} • {p.category || 'Standard'}</p>
                                                                                        </div>
                                                                                        <Plus className="w-4 h-4 text-blue-500" />
                                                                                    </div>
                                                                                ))
                                                                            ) : (
                                                                                <div className="p-4 text-center text-[10px] text-gray-500 font-bold uppercase">No unassigned players found</div>
                                                                            )}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 animate-in fade-in slide-in-from-top-2 duration-300">
                                                                {players.filter(p => p.category === item.name).length > 0 ? (
                                                                    players.filter(p => p.category === item.name).map(player => (
                                                                        <div key={`desk-assigned-player-${player.id}`} className={`flex items-center gap-3 p-3 rounded-xl border relative group/card ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-100 shadow-sm'}`}>
                                                                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center overflow-hidden border ${isDark ? 'bg-zinc-800 border-zinc-700' : 'bg-gray-50 border-gray-200'}`}>
                                                                                {player.photoUrl ? (
                                                                                    <MediaImage src={player.photoUrl} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                                                                                ) : (
                                                                                    <User className={`w-4 h-4 ${isDark ? 'text-zinc-600' : 'text-gray-400'}`} />
                                                                                )}
                                                                            </div>
                                                                            <div className="min-w-0 flex-1">
                                                                                <p className={`text-[11px] font-black uppercase truncate ${isDark ? 'text-zinc-100' : 'text-gray-800'}`}>{player.name}</p>
                                                                                <p className={`text-[9px] font-bold uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>{player.role}</p>
                                                                            </div>
                                                                            <button 
                                                                                onClick={(e) => {
                                                                                    e.stopPropagation();
                                                                                    handleRemovePlayerFromCategory(player.id);
                                                                                }}
                                                                                className="opacity-0 group-hover/card:opacity-100 p-2 rounded-lg text-red-500 hover:bg-red-500/10 transition-all active:scale-95"
                                                                                title="Remove from category"
                                                                            >
                                                                                <Trash2 className="w-3.5 h-3.5" />
                                                                            </button>
                                                                        </div>
                                                                    ))
                                                                ) : (
                                                                    <div className="col-span-full py-4 text-center">
                                                                        <p className={`text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-600' : 'text-gray-400'}`}>No players assigned to this category</p>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                )}
                                            </React.Fragment>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                    )
                )}
                {activeTab === 'CAPTAIN_CODES' && (
                    <div className="space-y-6 animate-fade-in">
                        <div className="flex justify-between items-center mb-4">
                            <h2 className="text-xl font-black text-gray-800 uppercase tracking-tighter">Captain Code Management ({captainCodes.length})</h2>
                            <button onClick={() => { setEditCode({ code: '', assignedTo: '', teamName: '', usageLimit: 1, isActive: true }); setShowCodeModal(true); }} className="bg-blue-600 text-white px-6 py-2 rounded-xl text-[10px] font-black uppercase flex items-center gap-2 shadow-lg shadow-blue-600/20 hover:bg-blue-700 transition-all">
                                <Plus className="w-4 h-4"/> Create Code
                            </button>
                        </div>
                        <div className={`rounded-[2rem] border shadow-sm overflow-hidden ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200 shadow-sm'}`}>
                            <div className="overflow-x-auto custom-scrollbar">
                                <table className="w-full text-left">
                                    <thead className={`border-b ${isDark ? 'bg-zinc-950/50 border-zinc-800' : 'bg-gray-50 border-gray-100'}`}>
                                        <tr>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Code</th>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Team Codes</th>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Assigned To</th>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Team Name</th>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest text-center ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Usage</th>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest text-center ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Team Usage</th>
                                            <th className={`px-6 py-4 text-[10px] font-black uppercase tracking-widest text-center ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Status</th>
                                            <th className="px-6 py-4 text-right"></th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {captainCodes.map(code => (
                                            <tr key={code.id} className={`transition-colors group ${isDark ? 'hover:bg-zinc-800/50' : 'hover:bg-gray-50'}`}>
                                                <td className="px-6 py-4">
                                                    <span className={`font-mono font-black text-sm ${isDark ? 'text-blue-400' : 'text-blue-600'}`}>{code.code}</span>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="flex flex-wrap gap-1 max-w-[150px]">
                                                        {code.teamCodes && code.teamCodes.length > 0 ? (
                                                            code.teamCodes.slice(0, 3).map((tc, i) => (
                                                                <span key={i} className={`px-2 py-0.5 rounded text-[8px] font-mono font-black border ${tc.isUsed ? (isDark ? 'bg-zinc-800 text-zinc-500 border-zinc-700' : 'bg-gray-100 text-gray-400 border-gray-200') : (isDark ? 'bg-amber-900/20 text-accent border-accent/20' : 'bg-amber-50 text-amber-600 border-amber-100')}`}>
                                                                    {tc.code}
                                                                </span>
                                                            ))
                                                        ) : (
                                                            <span className="text-gray-400 text-[10px]">-</span>
                                                        )}
                                                        {code.teamCodes && code.teamCodes.length > 3 && (
                                                            <span className="text-[8px] font-black text-gray-400">+{code.teamCodes.length - 3} more</span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <span className={`font-black text-sm uppercase ${isDark ? 'text-white' : 'text-gray-800'}`}>{code.assignedTo}</span>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <span className={`text-[10px] font-bold uppercase tracking-widest ${isDark ? 'text-zinc-500' : 'text-gray-500'}`}>{code.teamName || '-'}</span>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="flex flex-col gap-1">
                                                        <span className={`text-[10px] font-black uppercase ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>{code.currentUsage} / {code.usageLimit}</span>
                                                        <div className={`w-20 h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-gray-100'}`}>
                                                            <div 
                                                                className={`h-full transition-all ${code.currentUsage >= code.usageLimit ? 'bg-red-500' : 'bg-green-500'}`} 
                                                                style={{ width: `${Math.min(100, (code.currentUsage / code.usageLimit) * 100)}%` }}
                                                            />
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="flex flex-col gap-1">
                                                        <span className={`text-[10px] font-black uppercase ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>{code.teamUsedCount || 0} / {code.teamMaxPlayers || 11}</span>
                                                        <div className={`w-20 h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-gray-100'}`}>
                                                            <div 
                                                                className={`h-full transition-all ${(code.teamUsedCount || 0) >= (code.teamMaxPlayers || 11) ? 'bg-red-500' : 'bg-amber-500'}`} 
                                                                style={{ width: `${Math.min(100, ((code.teamUsedCount || 0) / (code.teamMaxPlayers || 11)) * 100)}%` }}
                                                            />
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <span className={`px-3 py-1 rounded-lg text-[9px] font-black uppercase tracking-widest border ${
                                                        !code.isActive ? (isDark ? 'bg-zinc-800 text-zinc-500 border-zinc-700' : 'bg-gray-100 text-gray-400 border-gray-200') :
                                                        code.currentUsage >= code.usageLimit ? (isDark ? 'bg-red-900/20 text-red-500 border-red-900/40' : 'bg-red-50 text-red-500 border-red-100') :
                                                        (isDark ? 'bg-green-900/20 text-green-500 border-green-900/40' : 'bg-green-50 text-green-600 border-green-100')
                                                    }`}>
                                                        {!code.isActive ? 'INACTIVE' : code.currentUsage >= code.usageLimit ? 'USED' : 'ACTIVE'}
                                                    </span>
                                                </td>
                                                <td className="px-6 py-4 text-right">
                                                    <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                        <button onClick={() => handleResetCodeUsage(code.id!)} className={`p-2 rounded-lg transition-colors ${isDark ? 'text-amber-500 hover:bg-zinc-800' : 'text-amber-500 hover:bg-amber-50'}`} title="Reset Usage"><RefreshCw className="w-4 h-4"/></button>
                                                        <button onClick={() => { setEditCode(code); setShowCodeModal(true); }} className={`p-2 rounded-lg transition-colors ${isDark ? 'text-blue-500 hover:bg-zinc-800' : 'text-blue-500 hover:bg-blue-50'}`}><Edit className="w-4 h-4"/></button>
                                                        <button onClick={() => handleDeleteCode(code.id!)} className={`p-2 rounded-lg transition-colors ${isDark ? 'text-red-400 hover:bg-zinc-800' : 'text-red-400 hover:bg-red-50'}`}><Trash2 className="w-4 h-4"/></button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                        {captainCodes.length === 0 && (
                                            <tr>
                                                <td colSpan={6} className="px-6 py-12 text-center">
                                                    <div className="max-w-xs mx-auto">
                                                        <Key className="w-12 h-12 text-gray-200 mx-auto mb-4" />
                                                        <p className="text-sm font-black text-gray-400 uppercase tracking-widest">No Captain Codes Established</p>
                                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-2">Create custom codes to authorize team captains</p>
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                )}
                {activeTab === 'REG_CODES' && (
                    !registrationCodesLoaded ? (
                        <TabLoader message="Loading Organizer Registration Codes from database..." isDark={isDark} />
                    ) : (
                        <div className="space-y-6 animate-fade-in">
                        <div className={`p-6 rounded-3xl border shadow-sm ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200'}`}>
                            <div className="mb-6">
                                <h2 className={`text-xl font-black uppercase tracking-tight ${isDark ? 'text-white' : 'text-gray-800'}`}>Organizer Registration Codes</h2>
                                <p className={`text-[10px] font-black uppercase tracking-widest mt-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Provide custom organizer codes to bypass slot limits or waitlist rules for friends.</p>
                            </div>

                            <div className={`p-6 rounded-2xl border ${isDark ? 'bg-zinc-950/40 border-zinc-850' : 'bg-gray-50/50 border-gray-100'}`}>
                                <h3 className="text-xs font-black uppercase tracking-widest text-amber-500 mb-4">
                                    {editRegCode.id ? 'Edit Registration Code' : 'Create New Registration Code'}
                                </h3>
                                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Registration Code</label>
                                        <input 
                                            required 
                                            type="text" 
                                            className={`w-full rounded-xl px-4 py-3 font-black outline-none transition-all uppercase font-mono text-xs ${
                                                isDark 
                                                ? 'bg-zinc-855 border border-zinc-800 text-amber-400 focus:bg-zinc-900 focus:border-amber-500' 
                                                : 'bg-white border-2 border-gray-100 text-amber-600 focus:bg-white focus:border-amber-400'
                                            }`} 
                                            value={editRegCode.code || ''} 
                                            onChange={e => setEditRegCode({...editRegCode, code: e.target.value.toUpperCase()})} 
                                            placeholder="e.g. FRIENDVIP15" 
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Usage Limit</label>
                                        <input 
                                            required 
                                            type="number" 
                                            min="1" 
                                            className={`w-full rounded-xl px-4 py-3 font-bold outline-none transition-all text-xs ${
                                                isDark 
                                                ? 'bg-zinc-855 border border-zinc-800 text-white focus:bg-zinc-900' 
                                                : 'bg-white border-2 border-gray-100 text-gray-700 focus:bg-white'
                                            }`} 
                                            value={editRegCode.usageLimit || 1} 
                                            onChange={e => setEditRegCode({...editRegCode, usageLimit: Number(e.target.value)})} 
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Fee Payment</label>
                                        <div className="flex gap-2">
                                            {[
                                                { value: 'false', label: 'Require Fee' },
                                                { value: 'true', label: 'Waive Fee' }
                                            ].map(opt => {
                                                const isWaived = (editRegCode.waiveFee === true ? 'true' : 'false') === opt.value;
                                                return (
                                                    <button
                                                        key={opt.value}
                                                        type="button"
                                                        onClick={() => setEditRegCode({...editRegCode, waiveFee: opt.value === 'true'})}
                                                        className={`flex-1 px-3 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border ${
                                                            isWaived
                                                            ? opt.value === 'true'
                                                                ? 'bg-purple-600 border-purple-500 text-white shadow-lg'
                                                                : isDark
                                                                    ? 'bg-amber-500 border-amber-500 text-black shadow-lg shadow-amber-500/25'
                                                                    : 'bg-amber-500 text-white border-amber-500 shadow-lg'
                                                            : isDark
                                                                ? 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:bg-zinc-750'
                                                                : 'bg-white border-2 border-gray-100 text-gray-400 hover:bg-gray-50'
                                                        }`}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Status</label>
                                        <div className="flex gap-2">
                                            {[
                                                { value: 'true', label: 'Active' },
                                                { value: 'false', label: 'Muted' }
                                            ].map(opt => {
                                                const isActive = (editRegCode.isActive === false ? 'false' : 'true') === opt.value;
                                                return (
                                                    <button
                                                        key={opt.value}
                                                        type="button"
                                                        onClick={() => setEditRegCode({...editRegCode, isActive: opt.value === 'true'})}
                                                        className={`flex-1 px-4 py-3 rounded-xl text-xs font-black uppercase tracking-widest transition-all border ${
                                                            isActive
                                                            ? isDark
                                                                ? 'bg-amber-500 border-amber-500 text-black shadow-lg shadow-amber-500/25'
                                                                : 'bg-amber-500 text-white border-amber-500 shadow-lg'
                                                            : isDark
                                                                ? 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:bg-zinc-750'
                                                                : 'bg-white border-2 border-gray-100 text-gray-400 hover:bg-gray-50'
                                                        }`}
                                                    >
                                                        {opt.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>
                                <div className="mt-4 flex gap-2 justify-end">
                                    {editRegCode.id && (
                                        <button 
                                            type="button"
                                            onClick={() => setEditRegCode({ code: '', assignedTo: 'General Code', usageLimit: 1, isActive: true, waiveFee: false })}
                                            className={`px-4 py-2 text-[10px] uppercase font-black tracking-widest rounded-xl transition-all ${
                                                isDark ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                                            }`}
                                        >
                                            Cancel Edit
                                        </button>
                                    )}
                                    <button 
                                        onClick={handleSaveRegCode}
                                        className="btn-golden px-6 py-2.5 text-[10px] uppercase font-black tracking-widest rounded-xl flex items-center gap-2"
                                    >
                                        {editRegCode.id ? 'Save Changes' : 'Create Code'}
                                    </button>
                                </div>
                            </div>
                        </div>

                        <div className={`rounded-3xl border shadow-sm overflow-hidden ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200'}`}>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className={`${isDark ? 'bg-zinc-800/50 border-b border-zinc-800' : 'bg-gray-50 border-b border-gray-100'}`}>
                                            <th className="px-6 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Code Key</th>
                                            <th className="px-6 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Fee Requirement</th>
                                            <th className="px-6 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Usages (Used / Limit)</th>
                                            <th className="px-6 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Status</th>
                                            <th className="px-6 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className={`divide-y ${isDark ? 'divide-zinc-800' : 'divide-gray-50'}`}>
                                        {registrationCodes.map(code => (
                                            <tr key={code.id} className={`group hover:${isDark ? 'bg-zinc-850' : 'bg-gray-50/50'} transition-all`}>
                                                <td className="px-6 py-4">
                                                    <div className="flex items-center gap-2">
                                                        <span className={`px-3 py-1.5 rounded-lg border-2 font-mono text-xs font-black uppercase tracking-wider ${
                                                            isDark ? 'bg-black/40 border-accent/25 text-accent' : 'bg-blue-50 border-blue-100 text-blue-600'
                                                        }`}>
                                                            {code.code}
                                                        </span>
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <span className={`px-3 py-1 rounded-lg text-[9px] font-black uppercase tracking-widest border ${
                                                        code.waiveFee
                                                            ? 'bg-purple-900/20 text-purple-400 border-purple-800/40'
                                                            : isDark
                                                                ? 'bg-zinc-850 text-zinc-400 border-zinc-800'
                                                                : 'bg-emerald-50 text-emerald-600 border-emerald-100'
                                                    }`}>
                                                        {code.waiveFee ? 'WAIVED (FREE)' : 'PAYMENT REQUIRED'}
                                                    </span>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <div className="flex flex-col gap-1">
                                                        <span className={`text-[10px] font-black uppercase ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>{code.currentUsage || 0} / {code.usageLimit}</span>
                                                        <div className={`w-28 h-1.5 rounded-full overflow-hidden ${isDark ? 'bg-zinc-800' : 'bg-gray-100'}`}>
                                                            <div 
                                                                className={`h-full transition-all ${(code.currentUsage || 0) >= code.usageLimit ? 'bg-red-500' : 'bg-green-500'}`} 
                                                                style={{ width: `${Math.min(100, (((code.currentUsage || 0) / code.usageLimit) * 100))}%` }}
                                                            />
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-6 py-4">
                                                    <span className={`px-3 py-1 rounded-lg text-[9px] font-black uppercase tracking-widest border ${
                                                        !code.isActive ? (isDark ? 'bg-zinc-850 text-zinc-500 border-zinc-800' : 'bg-gray-100 text-gray-400 border-gray-200') :
                                                        (code.currentUsage || 0) >= code.usageLimit ? (isDark ? 'bg-red-900/20 text-red-500 border-red-900/40' : 'bg-red-50 text-red-500 border-red-100') :
                                                        (isDark ? 'bg-green-900/20 text-green-500 border-green-900/40' : 'bg-green-50 text-green-600 border-green-100')
                                                    }`}>
                                                        {!code.isActive ? 'INACTIVE' : (code.currentUsage || 0) >= code.usageLimit ? 'EXHAUSTED' : 'ACTIVE'}
                                                    </span>
                                                </td>
                                                <td className="px-6 py-4 text-right">
                                                    <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                                        <button onClick={() => handleResetRegCodeUsage(code.id!)} className={`p-2 rounded-lg transition-colors ${isDark ? 'text-amber-500 hover:bg-zinc-800' : 'text-amber-500 hover:bg-amber-50'}`} title="Reset Usage"><RefreshCw className="w-4 h-4"/></button>
                                                        <button onClick={() => { setEditRegCode(code); setShowRegCodeModal(true); }} className={`p-2 rounded-lg transition-colors ${isDark ? 'text-blue-500 hover:bg-zinc-800' : 'text-blue-500 hover:bg-blue-50'}`}><Edit className="w-4 h-4"/></button>
                                                        <button onClick={() => handleDeleteRegCode(code.id!)} className={`p-2 rounded-lg transition-colors ${isDark ? 'text-red-400 hover:bg-zinc-800' : 'text-red-400 hover:bg-red-50'}`}><Trash2 className="w-4 h-4"/></button>
                                                    </div>
                                                </td>
                                            </tr>
                                        ))}
                                        {registrationCodes.length === 0 && (
                                            <tr>
                                                <td colSpan={5} className="px-6 py-12 text-center">
                                                    <div className="max-w-xs mx-auto">
                                                        <Key className="w-12 h-12 text-gray-200 mx-auto mb-4" />
                                                        <p className="text-sm font-black text-gray-400 uppercase tracking-widest">No Organizer Codes Established</p>
                                                        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mt-2">Generate codes to give late slot allocation to select players.</p>
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>

                        {/* REDEMPTIONS VIEW */}
                        <div className={`p-6 rounded-3xl border shadow-sm ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200'}`}>
                            <h3 className={`text-md font-black uppercase tracking-tight mb-4 ${isDark ? 'text-white' : 'text-gray-800'}`}>Code Redemptions Log</h3>
                            <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className={`${isDark ? 'bg-zinc-800 border-b border-zinc-700' : 'bg-gray-50 border-b border-gray-100'}`}>
                                            <th className="px-4 py-3 text-[9px] font-black text-gray-400 uppercase tracking-widest">Code Key</th>
                                            <th className="px-4 py-3 text-[9px] font-black text-gray-400 uppercase tracking-widest">Player Name</th>
                                            <th className="px-4 py-3 text-[9px] font-black text-gray-400 uppercase tracking-widest">Redeemed At</th>
                                            <th className="px-4 py-3 text-[9px] font-black text-gray-400 uppercase tracking-widest">Reg ID</th>
                                        </tr>
                                    </thead>
                                    <tbody className={`divide-y ${isDark ? 'divide-zinc-800' : 'divide-gray-50'}`}>
                                        {registrationCodes.flatMap(code => 
                                            (code.redemptions || []).map((red, rIdx) => ({
                                                id: `${code.id}-${rIdx}`,
                                                code: code.code,
                                                playerName: red.playerName,
                                                registeredAt: red.registeredAt,
                                                registrationID: red.registrationID
                                            }))
                                        ).sort((a,b) => b.registeredAt - a.registeredAt).map(red => (
                                            <tr key={red.id} className={`hover:${isDark ? 'bg-zinc-850' : 'bg-gray-50/50'}`}>
                                                <td className="px-4 py-3">
                                                    <span className={`px-2 py-1 rounded font-mono text-[10px] font-black border uppercase ${
                                                        isDark ? 'bg-black/30 border-accent/20 text-accent' : 'bg-blue-50 border-blue-100 text-blue-600'
                                                    }`}>
                                                        {red.code}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <span className={`font-black text-xs uppercase ${isDark ? 'text-white' : 'text-gray-800'}`}>{red.playerName}</span>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <span className={`text-[10px] font-bold text-gray-500 uppercase`}>{new Date(red.registeredAt).toLocaleString()}</span>
                                                </td>
                                                <td className="px-4 py-3 font-mono text-[9px] text-gray-400 lowercase">{red.registrationID || '-'}</td>
                                            </tr>
                                        ))}
                                        {registrationCodes.every(code => !code.redemptions || code.redemptions.length === 0) && (
                                            <tr>
                                                <td colSpan={4} className="px-6 py-6 text-center text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                                                    No redemptions logged yet.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                    )
                )}
                {activeTab === 'WAITLIST' && (
                    !waitlistLoaded ? (
                        <TabLoader message="Loading Player Waitlist from database..." isDark={isDark} />
                    ) : (
                        <div className="space-y-6 animate-fade-in">
                        <div className="flex justify-between items-center bg-white p-6 rounded-3xl border border-gray-200 shadow-sm">
                            <div>
                                <h2 className="text-xl font-black text-gray-800 uppercase tracking-tight">Waitlist Registry</h2>
                                <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mt-1">Players interested after slots filled</p>
                            </div>
                            <div className="flex items-center gap-3">
                                <div className="bg-amber-50 px-4 py-2 rounded-xl border border-amber-100">
                                    <p className="text-[9px] font-black text-amber-600 uppercase tracking-widest">Total Waitlist</p>
                                    <p className="text-xl font-black text-amber-700">{waitlist.length}</p>
                                </div>
                            </div>
                        </div>

                        <div className="bg-white rounded-3xl border border-gray-200 shadow-sm overflow-hidden">
                            <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className="bg-gray-50 border-b border-gray-100">
                                            <th className="px-6 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Player Name</th>
                                            <th className="px-6 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Mobile Number</th>
                                            <th className="px-6 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Joined At</th>
                                            <th className="px-6 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-right">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-50">
                                        {waitlist.length === 0 ? (
                                            <tr>
                                                <td colSpan={4} className="px-6 py-12 text-center">
                                                    <Users className="w-12 h-12 text-gray-200 mx-auto mb-4" />
                                                    <p className="text-xs font-black text-gray-400 uppercase tracking-widest">No warriors on waitlist yet</p>
                                                </td>
                                            </tr>
                                        ) : (
                                            waitlist.map((player) => (
                                                <tr key={player.id} className="hover:bg-gray-50/50 transition-colors group">
                                                    <td className="px-6 py-4">
                                                        <p className="font-black text-gray-800 uppercase text-xs">{player.fullName}</p>
                                                    </td>
                                                    <td className="px-6 py-4">
                                                        <div className="flex items-center gap-2">
                                                            <Phone className="w-3 h-3 text-gray-400" />
                                                            <p className="font-bold text-gray-600 text-xs">{player.mobile}</p>
                                                        </div>
                                                    </td>
                                                    <td className="px-6 py-4 text-xs font-bold text-gray-400">
                                                        {new Date(player.createdAt).toLocaleString()}
                                                    </td>
                                                    <td className="px-6 py-4 text-right">
                                                        <button 
                                                            onClick={async () => {
                                                                setConfirmAction({
                                                                    title: "Remove from Waitlist",
                                                                    message: "Remove from waitlist?",
                                                                    onConfirm: async () => {
                                                                        await db.collection('auctions').doc(id).collection('waitlist').doc(player.id).delete();
                                                                        setConfirmAction(null);
                                                                    }
                                                                });
                                                            }}
                                                            className="p-2 text-red-400 hover:bg-red-50 rounded-lg transition-colors"
                                                        >
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))
                                        )}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    </div>
                    )
                )}
                {activeTab === 'RECOLLECTION' && (
                    <div className="space-y-6 animate-fade-in">
                        <RecollectionManager embedded={true} />
                    </div>
                )}
                {activeTab === 'EXPORT' && (
                    <div className="space-y-8 animate-fade-in">
                        <div className={`rounded-[2rem] border shadow-sm p-8 ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-200'}`}>
                            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-8">
                                <div className="flex items-center gap-4">
                                    <div className="p-3 bg-green-100 text-green-600 rounded-2xl">
                                        <FileSpreadsheet className="w-6 h-6" />
                                    </div>
                                    <div>
                                        <h2 className={`text-2xl font-black uppercase tracking-tight ${isDark ? 'text-white' : 'text-gray-800'}`}>Auction Summary & Export</h2>
                                        <p className={`text-[10px] font-bold uppercase tracking-widest mt-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Export team lists and player data to Excel</p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-3">
                                    <div className="bg-blue-50 px-4 py-2 rounded-xl border border-blue-100">
                                        <p className="text-[9px] font-black text-blue-600 uppercase tracking-widest">Total Teams</p>
                                        <p className="text-xl font-black text-blue-700">{teams.length}</p>
                                    </div>
                                    <div className="bg-indigo-50 px-4 py-2 rounded-xl border border-indigo-100">
                                        <p className="text-[9px] font-black text-indigo-600 uppercase tracking-widest">Sold Players</p>
                                        <p className="text-xl font-black text-indigo-700">{players.filter(p => p.status === 'SOLD').length}</p>
                                    </div>
                                </div>
                            </div>

                            {/* Registration-Style Full Summary Export Hub (Fields, Per-Player Checkboxes, Styled Excel, A4 PDF) */}
                            <div className="mb-8">
                                <SummaryExportHub
                                    teams={teams}
                                    players={players}
                                    registrations={registrations}
                                    registrationConfig={regConfig}
                                    categories={categories}
                                    auctionTitle={auction?.title || 'Auction'}
                                    auctionLogoUrl={auction?.logoUrl}
                                    systemBranding={systemBranding}
                                    draftHistory={auction?.draftBoardState?.history}
                                    isDark={isDark}
                                    defaultExpanded={true}
                                    onNotify={showNotification}
                                />
                            </div>

                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                                <div className="lg:col-span-2 space-y-6">
                                    <div className={`p-6 rounded-3xl border ${isDark ? 'bg-zinc-950/50 border-zinc-800' : 'bg-gray-50/50 border-gray-100'}`}>
                                        <h3 className={`text-xs font-black uppercase tracking-widest mb-4 flex items-center gap-2 ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>
                                            <ListChecks className="w-4 h-4" /> Quick Master Workbook Columns
                                        </h3>
                                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                                            {[
                                                { id: 'name', label: 'Player Name' },
                                                { id: 'mobile', label: 'Mobile Number' },
                                                { id: 'category', label: 'Category' },
                                                { id: 'role', label: 'Role' },
                                                { id: 'soldPrice', label: 'Sold Price' },
                                                { id: 'soldTo', label: 'Sold To (Team)' },
                                                { id: 'isTraded', label: 'Trade Info' },
                                                ...regConfig.customFields.map(f => ({ id: `cf_${f.id}`, label: f.label })),
                                                { id: 'jerseyName', label: 'Jersey Name' },
                                                { id: 'jerseyNumber', label: 'Jersey Number' },
                                                { id: 'jerseySize', label: 'Jersey Size' }
                                            ].map(field => (
                                                <button
                                                    key={field.id}
                                                    onClick={() => {
                                                        const current = [...(selectedFields || [])];
                                                        if (current.includes(field.id)) {
                                                            setSelectedFields(current.filter(f => f !== field.id));
                                                        } else {
                                                            setSelectedFields([...current, field.id]);
                                                        }
                                                    }}
                                                    className={`flex items-center gap-3 p-3 rounded-xl border-2 transition-all text-left ${
                                                        selectedFields.includes(field.id)
                                                        ? 'bg-blue-600 border-blue-600 text-white shadow-lg shadow-blue-600/20'
                                                        : (isDark ? 'bg-zinc-900 border-zinc-800 text-zinc-500 hover:border-zinc-700' : 'bg-white border-gray-200 text-gray-400 hover:border-blue-200')
                                                    }`}
                                                >
                                                    {selectedFields.includes(field.id) ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
                                                    <span className="text-[10px] font-black uppercase tracking-tight truncate">{field.label}</span>
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap gap-4">
                                        <button
                                            onClick={() => {
                                                const allFields = [
                                                    'name', 'mobile', 'category', 'role', 'soldPrice', 'soldTo', 'isTraded',
                                                    ...regConfig.customFields.map(f => `cf_${f.id}`),
                                                    'jerseyName', 'jerseyNumber', 'jerseySize'
                                                ];
                                                setSelectedFields(allFields);
                                            }}
                                            className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700' : 'bg-gray-100 border-gray-200 text-gray-500 hover:bg-gray-200'}`}
                                        >
                                            Select All
                                        </button>
                                        <button
                                            onClick={() => setSelectedFields(['name', 'soldPrice', 'soldTo'])}
                                            className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${isDark ? 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700' : 'bg-gray-100 border-gray-200 text-gray-500 hover:bg-gray-200'}`}
                                        >
                                            Reset Defaults
                                        </button>
                                    </div>
                                </div>

                                <div className="space-y-6">
                                    <div className={`p-8 rounded-3xl border text-center space-y-4 ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-gradient-to-b from-amber-50 to-amber-100/40 border-amber-300'}`}>
                                        <div className="w-16 h-16 bg-gradient-to-br from-amber-400 to-amber-600 text-black rounded-2xl flex items-center justify-center mx-auto shadow-xl shadow-amber-500/20">
                                            <Trophy className="w-8 h-8 stroke-[2.5]" />
                                        </div>
                                        <div>
                                            <h4 className={`text-lg font-black uppercase tracking-tight ${isDark ? 'text-white' : 'text-gray-900'}`}>Auction Awards &amp; Leaderboard</h4>
                                            <p className={`text-[10px] font-bold uppercase tracking-widest mt-1 ${isDark ? 'text-zinc-500' : 'text-amber-700'}`}>👑 King · 🎯 Value Pick · 💰 Smart Spender · ⚡ Fast Deal</p>
                                        </div>
                                        <p className="text-xs text-gray-500 leading-relaxed italic">
                                            Automated tournament honors spotlighting the most expensive buy, top tactical value picks, smartest franchise spender, and rapid hammer deals.
                                        </p>
                                        <button 
                                            onClick={() => setShowAwardsModal(true)}
                                            className="w-full bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-black py-4 rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 active:scale-95 transition-all text-xs uppercase tracking-widest"
                                        >
                                            <Trophy className="w-4 h-4 stroke-[2.5]" />
                                            View Awards &amp; Leaderboard
                                        </button>
                                    </div>

                                    <div className={`p-8 rounded-3xl border text-center space-y-4 ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-amber-50/50 border-amber-200/60'}`}>
                                        <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-2xl flex items-center justify-center mx-auto shadow-lg shadow-amber-600/10">
                                            <Sparkles className="w-8 h-8" />
                                        </div>
                                        <div>
                                            <h4 className={`text-lg font-black uppercase tracking-tight ${isDark ? 'text-white' : 'text-gray-800'}`}>Squad Posters</h4>
                                            <p className={`text-[10px] font-bold uppercase tracking-widest mt-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>6 Visual Themes with SM SPORTS Branding</p>
                                        </div>
                                        <p className="text-xs text-gray-500 leading-relaxed italic">
                                            High-res graphic poster with circular player photos, tournament title, team logo, and owner designated as captain.
                                        </p>
                                        <button 
                                            onClick={() => { setModalTeamId(undefined); setShowPosterModal(true); }}
                                            className="w-full bg-amber-500 hover:bg-amber-400 text-black font-black py-4 rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 active:scale-95 transition-all text-xs uppercase tracking-widest"
                                        >
                                            <Sparkles className="w-4 h-4" />
                                            Select Theme &amp; Download Poster
                                        </button>
                                    </div>

                                    <div className={`p-8 rounded-3xl border text-center space-y-4 ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-blue-50/50 border-blue-200/60'}`}>
                                        <div className="w-16 h-16 bg-blue-100 text-blue-600 rounded-2xl flex items-center justify-center mx-auto shadow-lg shadow-blue-600/10">
                                            <FileText className="w-8 h-8" />
                                        </div>
                                        <div>
                                            <h4 className={`text-lg font-black uppercase tracking-tight ${isDark ? 'text-white' : 'text-gray-800'}`}>Team Roster PDF</h4>
                                            <p className={`text-[10px] font-bold uppercase tracking-widest mt-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Select fields including jersey specs</p>
                                        </div>
                                        <p className="text-xs text-gray-500 leading-relaxed italic">
                                            Export official PDF tables with custom toggles for Jersey Name, Jersey Number, Size, Role, and Owner (Captain).
                                        </p>
                                        <button 
                                            onClick={() => { setModalTeamId('ALL'); setShowPdfModal(true); }}
                                            className="w-full bg-blue-600 hover:bg-blue-700 text-white font-black py-4 rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20 active:scale-95 transition-all text-xs uppercase tracking-widest"
                                        >
                                            <Download className="w-4 h-4" />
                                            Download Squad PDF
                                        </button>
                                    </div>

                                    <div className={`p-8 rounded-3xl border text-center space-y-4 ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-purple-50/50 border-purple-200/60'}`}>
                                        <div className="w-16 h-16 bg-purple-100 text-purple-600 rounded-2xl flex items-center justify-center mx-auto shadow-lg shadow-purple-600/10">
                                            <Camera className="w-8 h-8" />
                                        </div>
                                        <div>
                                            <h4 className={`text-lg font-black uppercase tracking-tight ${isDark ? 'text-white' : 'text-gray-800'}`}>Squad Photo Cards PDF</h4>
                                            <p className={`text-[10px] font-bold uppercase tracking-widest mt-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>High-Res Player Photos &amp; Specs</p>
                                        </div>
                                        <p className="text-xs text-gray-500 leading-relaxed italic">
                                            Export PDF with high-res player profile photos, jersey specs, prices, roles, and SM SPORTS branding in 4 or 6 cards/page layouts.
                                        </p>
                                        <button 
                                            onClick={() => { setModalTeamId('ALL'); setShowPhotoPdfModal(true); }}
                                            className="w-full bg-purple-600 hover:bg-purple-500 text-white font-black py-4 rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-purple-600/20 active:scale-95 transition-all text-xs uppercase tracking-widest"
                                        >
                                            <Camera className="w-4 h-4" />
                                            Export Photo PDF (All)
                                        </button>
                                    </div>

                                    <div className={`p-8 rounded-3xl border text-center space-y-4 ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-green-50/50 border-green-100'}`}>
                                        <div className="w-16 h-16 bg-green-100 text-green-600 rounded-2xl flex items-center justify-center mx-auto shadow-lg shadow-green-600/10">
                                            <FileSpreadsheet className="w-8 h-8" />
                                        </div>
                                        <div>
                                            <h4 className={`text-lg font-black uppercase tracking-tight ${isDark ? 'text-white' : 'text-gray-800'}`}>Export Master File</h4>
                                            <p className={`text-[10px] font-bold uppercase tracking-widest mt-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>One file with all team tabs</p>
                                        </div>
                                        <p className="text-xs text-gray-500 leading-relaxed italic">
                                            Generates a professional Excel workbook where each team gets its own sheet containing their purchased players.
                                        </p>
                                        <button 
                                            onClick={() => handleExportExcel('MASTER')}
                                            className="w-full btn-golden py-4 rounded-2xl flex items-center justify-center gap-3 text-xs uppercase tracking-widest"
                                        >
                                            <Download className="w-5 h-5" />
                                            Download Master Excel
                                        </button>
                                    </div>

                                    <div className={`p-8 rounded-3xl border text-center space-y-4 ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-indigo-50/50 border-indigo-100'}`}>
                                        <div className="w-16 h-16 bg-indigo-100 text-indigo-600 rounded-2xl flex items-center justify-center mx-auto shadow-lg shadow-indigo-600/10">
                                            <Printer className="w-8 h-8" />
                                        </div>
                                        <div>
                                            <h4 className={`text-lg font-black uppercase tracking-tight ${isDark ? 'text-white' : 'text-gray-800'}`}>Auction Summary</h4>
                                            <p className={`text-[10px] font-bold uppercase tracking-widest mt-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>View final squad standings</p>
                                        </div>
                                        <div className="flex gap-2">
                                            <button 
                                                onClick={() => setViewSummary(true)}
                                                className={`flex-1 py-4 rounded-2xl text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 border transition-all ${isDark ? 'bg-zinc-800 border-zinc-700 text-white hover:bg-zinc-700' : 'bg-white border-indigo-200 text-indigo-600 hover:bg-indigo-50'}`}
                                            >
                                                <Eye className="w-4 h-4" /> View Summary
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Summary View Overlay */}
                        {viewSummary && (
                            <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-[200] flex flex-col items-center justify-center p-4">
                                <div className={`w-full max-w-6xl h-full max-h-[90vh] rounded-[2.5rem] flex flex-col shadow-2xl overflow-hidden ${isDark ? 'bg-zinc-950 border border-zinc-800' : 'bg-white'}`}>
                                    <div className={`p-8 border-b flex justify-between items-center ${isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-gray-50/50'}`}>
                                        <div className="flex items-center gap-4">
                                            <div className="p-3 bg-blue-600 rounded-2xl text-white shadow-xl shadow-blue-600/20">
                                                <Trophy className="w-6 h-6" />
                                            </div>
                                            <div>
                                                <h3 className={`text-2xl font-black uppercase tracking-tight ${isDark ? 'text-white' : 'text-gray-800'}`}>Final Squad Standings</h3>
                                                <p className={`text-[10px] font-bold uppercase tracking-widest mt-1 ${isDark ? 'text-zinc-500' : 'text-gray-400'}`}>Real-time auction results with Owner &amp; Captain details</p>
                                            </div>
                                        </div>
                                        <button onClick={() => setViewSummary(false)} className={`p-4 rounded-2xl transition-all ${isDark ? 'hover:bg-zinc-800 text-zinc-400' : 'hover:bg-gray-100 text-gray-400'}`}><X className="w-8 h-8" /></button>
                                    </div>

                                    <div className="flex-1 overflow-y-auto p-8 custom-scrollbar">
                                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                                            {teams.map(team => {
                                                const teamPlayers = resolveTeamSquad(team, players);
                                                const spent = teamPlayers.reduce((acc, p) => acc + (p.soldPrice || 0), 0);
                                                const ownerName = team.ownerName || team.owner || '';
                                                const isOwnerCaptain = team.isOwnerCaptain !== false && !!ownerName;

                                                return (
                                                    <div key={team.id} className={`rounded-3xl border transition-all ${isDark ? 'bg-zinc-900/50 border-zinc-800 hover:border-zinc-700' : 'bg-white border-gray-100 shadow-sm hover:shadow-md'}`}>
                                                        <div className={`p-6 border-b flex items-center gap-4 ${isDark ? 'border-zinc-800' : 'border-gray-50'}`}>
                                                            {team.logoUrl ? (
                                                                <MediaImage src={team.logoUrl} className="w-12 h-12 object-contain bg-white rounded-xl p-1 border border-gray-100" />
                                                            ) : (
                                                                <div className="w-12 h-12 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center font-black text-xl">{team.name[0].toUpperCase()}</div>
                                                            )}
                                                            <div className="flex-1 min-w-0">
                                                                <h4 className={`text-sm font-black uppercase truncate ${isDark ? 'text-white' : 'text-gray-800'}`}>{team.name}</h4>
                                                                {team.isOwnerCaptain === false && team.captainName ? (
                                                                    <p className="text-[10px] font-black uppercase text-emerald-500 tracking-wider flex items-center gap-1 mt-0.5">
                                                                        <Crown className="w-2.5 h-2.5 text-amber-400 shrink-0" />
                                                                        <span>Captain: {team.captainName} (C) {ownerName ? `• Owner: ${ownerName}` : ''}</span>
                                                                    </p>
                                                                ) : ownerName ? (
                                                                    <p className="text-[10px] font-black uppercase text-amber-500 tracking-wider flex items-center gap-1 mt-0.5">
                                                                        <Shield className="w-2.5 h-2.5 text-amber-500 shrink-0" />
                                                                        <span>Owner &amp; Captain: {ownerName} {isOwnerCaptain && '(C)'}</span>
                                                                    </p>
                                                                ) : null}
                                                                <div className="flex items-center justify-between mt-1">
                                                                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">Players: {teamPlayers.length}</p>
                                                                    <p className="text-xs font-black text-blue-500 uppercase tracking-tight">Spent: {spent.toLocaleString()}</p>
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {/* Team Quick Actions: Poster & PDF */}
                                                        <div className="p-3 bg-gray-50/70 dark:bg-zinc-950/40 border-b border-gray-100 dark:border-zinc-800/80 grid grid-cols-3 gap-2">
                                                            <button 
                                                                onClick={() => { setModalTeamId(team.id); setShowPosterModal(true); }}
                                                                className="py-1.5 px-2 bg-amber-500/10 hover:bg-amber-500 text-amber-700 hover:text-black dark:text-amber-400 border border-amber-400/30 rounded-xl text-[9px] font-black uppercase tracking-wider flex items-center justify-center gap-1 transition-all"
                                                            >
                                                                <Sparkles className="w-3 h-3" /> Poster
                                                            </button>
                                                            <button 
                                                                onClick={() => { setModalTeamId(team.id); setShowPdfModal(true); }}
                                                                className="py-1.5 px-2 bg-blue-500/10 hover:bg-blue-600 text-blue-700 hover:text-white dark:text-blue-400 border border-blue-400/30 rounded-xl text-[9px] font-black uppercase tracking-wider flex items-center justify-center gap-1 transition-all"
                                                            >
                                                                <FileText className="w-3 h-3" /> Roster
                                                            </button>
                                                            <button 
                                                                onClick={() => { setModalTeamId(team.id); setShowPhotoPdfModal(true); }}
                                                                className="py-1.5 px-2 bg-purple-500/10 hover:bg-purple-600 text-purple-700 hover:text-white dark:text-purple-400 border border-purple-400/30 rounded-xl text-[9px] font-black uppercase tracking-wider flex items-center justify-center gap-1 transition-all"
                                                            >
                                                                <Camera className="w-3 h-3" /> Photo PDF
                                                            </button>
                                                        </div>

                                                        <div className="p-4 space-y-2">
                                                            {teamPlayers.length === 0 ? (
                                                                <div className="py-8 text-center opacity-30">
                                                                    <Users className="w-8 h-8 mx-auto mb-2" />
                                                                    <span className="text-[9px] font-black uppercase tracking-widest">No players acquired</span>
                                                                </div>
                                                            ) : (
                                                                teamPlayers.map(p => (
                                                                    <div key={p.id} className={`flex items-center justify-between p-2 rounded-xl text-[10px] ${isDark ? 'bg-zinc-950/30 hover:bg-zinc-950/60' : 'bg-gray-50/50 hover:bg-gray-50 transition-colors'}`}>
                                                                        <div className="min-w-0">
                                                                            <p className={`font-black uppercase truncate flex items-center gap-1.5 ${isDark ? 'text-zinc-300' : 'text-gray-700'}`}>
                                                                                <span>{p.name}</span>
                                                                                {(p.isCaptain || (team.captainId && String(team.captainId) === String(p.id))) && (
                                                                                    <span className="bg-amber-500/20 text-amber-500 border border-amber-500/30 text-[8px] font-black px-1 rounded">
                                                                                        (C)
                                                                                    </span>
                                                                                )}
                                                                            </p>
                                                                            <p className="text-[8px] font-bold text-gray-400 flex items-center gap-1 uppercase tracking-tighter">
                                                                                <Tag className="w-2 h-2" /> {p.category} • {p.role}
                                                                            </p>
                                                                        </div>
                                                                        <div className="text-right ml-2 shrink-0">
                                                                            <p className="font-black text-blue-600">₹{p.soldPrice?.toLocaleString()}</p>
                                                                            {p.isTraded && <span className="text-[7px] font-black bg-amber-100 text-amber-700 px-1 rounded uppercase">Traded</span>}
                                                                        </div>
                                                                    </div>
                                                                ))
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                    <div className={`p-6 border-t flex flex-wrap justify-between items-center gap-4 ${isDark ? 'bg-zinc-900/50 border-zinc-800' : 'bg-gray-50/50 border-gray-100'}`}>
                                        <div className="flex flex-wrap gap-2">
                                            <button 
                                                onClick={() => setShowAwardsModal(true)}
                                                className="bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black px-4 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest flex items-center gap-2 shadow-sm transition-all"
                                            >
                                                <Trophy className="w-4 h-4 stroke-[2.5]" /> Auction Awards
                                            </button>
                                            <button 
                                                onClick={() => { setModalTeamId(undefined); setShowPosterModal(true); }}
                                                className="bg-amber-500 hover:bg-amber-400 text-black px-4 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest flex items-center gap-2 shadow-sm transition-all"
                                            >
                                                <Sparkles className="w-4 h-4" /> Squad Posters
                                            </button>
                                            <button 
                                                onClick={() => { setModalTeamId('ALL'); setShowPdfModal(true); }}
                                                className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest flex items-center gap-2 shadow-sm transition-all"
                                            >
                                                <FileText className="w-4 h-4" /> Table PDF
                                            </button>
                                            <button 
                                                onClick={() => { setModalTeamId('ALL'); setShowPhotoPdfModal(true); }}
                                                className="bg-purple-600 hover:bg-purple-500 text-white px-4 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest flex items-center gap-2 shadow-sm transition-all"
                                            >
                                                <Camera className="w-4 h-4" /> Photo PDF
                                            </button>
                                        </div>
                                        <div className="flex gap-2">
                                            <button onClick={() => setViewSummary(false)} className={`px-6 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all ${isDark ? 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700' : 'bg-white border text-gray-400 hover:bg-gray-50'}`}>Close</button>
                                            <button onClick={() => handleExportExcel('MASTER')} className="btn-golden px-8 py-3 rounded-2xl flex items-center gap-2 text-[10px] font-black uppercase tracking-widest">
                                                <FileSpreadsheet className="w-4 h-4" /> Export Excel
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </main>

            {/* MODALS */}
            {showCodeModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
                    <div className="bg-white rounded-[2.5rem] w-full max-w-md overflow-hidden shadow-2xl border border-white/20 animate-scale-in">
                        <div className="p-8 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                            <div className="flex items-center gap-4">
                                <div className="p-3 bg-blue-600 rounded-2xl text-white shadow-lg shadow-blue-600/20">
                                    <Key className="w-6 h-6" />
                                </div>
                                <h3 className="text-xl font-black text-gray-800 uppercase tracking-tighter">{editCode.id ? 'Edit Code' : 'New Captain Code'}</h3>
                            </div>
                            <button onClick={() => setShowCodeModal(false)} className="p-2 hover:bg-gray-100 rounded-xl transition-all text-gray-400"><X className="w-6 h-6" /></button>
                        </div>
                        <form onSubmit={handleSaveCode} className="p-8 space-y-6">
                            <div className="space-y-4">
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Captain Code</label>
                                        <input required type="text" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-black text-blue-600 focus:bg-white focus:border-blue-400 outline-none transition-all uppercase font-mono" value={editCode.code} onChange={e => setEditCode({...editCode, code: e.target.value.toUpperCase()})} placeholder="e.g. CAPTAIN01" />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Team Player Codes</label>
                                        <div className="space-y-2 max-h-40 overflow-y-auto custom-scrollbar p-2 bg-gray-50 rounded-xl border border-gray-100">
                                            {editCode.teamCodes?.map((tc, idx) => (
                                                <div key={idx} className="flex items-center gap-2">
                                                    <input 
                                                        type="text" 
                                                        className={`flex-1 bg-white border rounded-lg px-3 py-1.5 text-xs font-mono font-black uppercase ${tc.isUsed ? 'text-gray-400 border-gray-100' : 'text-amber-600 border-gray-200'}`}
                                                        value={tc.code}
                                                        disabled={tc.isUsed}
                                                        onChange={e => {
                                                            const newCodes = [...(editCode.teamCodes || [])];
                                                            newCodes[idx].code = e.target.value.toUpperCase();
                                                            setEditCode({...editCode, teamCodes: newCodes});
                                                        }}
                                                        placeholder="CODE"
                                                    />
                                                    {!tc.isUsed && (
                                                        <button 
                                                            type="button"
                                                            onClick={() => {
                                                                const newCodes = editCode.teamCodes?.filter((_, i) => i !== idx);
                                                                setEditCode({...editCode, teamCodes: newCodes});
                                                            }}
                                                            className="p-1.5 text-red-400 hover:bg-red-50 rounded-lg"
                                                        >
                                                            <X className="w-4 h-4" />
                                                        </button>
                                                    )}
                                                </div>
                                            ))}
                                            <button 
                                                type="button"
                                                onClick={() => setEditCode({...editCode, teamCodes: [...(editCode.teamCodes || []), { code: '', isUsed: false }]})}
                                                className="w-full py-2 border-2 border-dashed border-gray-200 rounded-xl text-[10px] font-black text-gray-400 uppercase hover:border-amber-400 hover:text-amber-500 transition-all"
                                            >
                                                + Add Code
                                            </button>
                                        </div>
                                        <button 
                                            type="button"
                                            onClick={() => {
                                                const prefix = editCode.teamName?.substring(0, 3).toUpperCase() || 'T1';
                                                const count = editCode.teamMaxPlayers || 11;
                                                const generated = Array.from({ length: count }, (_, i) => ({
                                                    code: `${prefix}P${(i + 1).toString().padStart(2, '0')}`,
                                                    isUsed: false
                                                }));
                                                setEditCode({...editCode, teamCodes: generated});
                                            }}
                                            className="mt-2 text-[9px] font-black text-blue-600 uppercase tracking-widest hover:underline flex items-center gap-1"
                                        >
                                            <RefreshCw className="w-3 h-3" /> Auto-Generate {editCode.teamMaxPlayers || 11} Codes
                                        </button>
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Assigned Captain Name</label>
                                    <input required type="text" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editCode.assignedTo} onChange={e => setEditCode({...editCode, assignedTo: e.target.value})} placeholder="Enter captain's name" />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Team Name (Optional)</label>
                                    <input type="text" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editCode.teamName} onChange={e => setEditCode({...editCode, teamName: e.target.value})} placeholder="Enter team name" />
                                </div>
                                <div className="grid grid-cols-3 gap-4">
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Usage Limit</label>
                                        <input required type="number" min="1" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editCode.usageLimit} onChange={e => setEditCode({...editCode, usageLimit: Number(e.target.value)})} />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Team Max</label>
                                        <input required type="number" min="1" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editCode.teamMaxPlayers} onChange={e => setEditCode({...editCode, teamMaxPlayers: Number(e.target.value)})} />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Status</label>
                                        <div className="grid grid-cols-2 gap-2">
                                            <button 
                                                type="button" 
                                                onClick={() => setEditCode({...editCode, isActive: true})} 
                                                className={`py-3 rounded-xl font-black uppercase text-[10px] tracking-widest transition-all border-2 ${editCode.isActive ? 'bg-green-50 border-green-500 text-green-600 shadow-lg shadow-green-500/10' : 'bg-gray-50 border-gray-100 text-gray-400 hover:border-gray-200'}`}
                                            >
                                                Active
                                            </button>
                                            <button 
                                                type="button" 
                                                onClick={() => setEditCode({...editCode, isActive: false})} 
                                                className={`py-3 rounded-xl font-black uppercase text-[10px] tracking-widest transition-all border-2 ${!editCode.isActive ? 'bg-red-50 border-red-500 text-red-600 shadow-lg shadow-red-500/10' : 'bg-gray-50 border-gray-100 text-gray-400 hover:border-gray-200'}`}
                                            >
                                                Inactive
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <button type="submit" className="w-full bg-blue-600 hover:bg-blue-700 text-white font-black py-4 rounded-2xl shadow-xl transition-all uppercase text-xs tracking-widest active:scale-95">Create Code</button>
                        </form>
                    </div>
                </div>
            )}



            {showModal && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
                    <div className={`bg-white rounded-[2rem] shadow-2xl w-full overflow-hidden border border-gray-200 animate-slide-up max-h-[90vh] flex flex-col ${modalType === 'PLAYER' || modalType === 'TEAM' ? 'max-w-2xl' : 'max-w-sm'}`}>
                        <div className="bg-blue-600 p-6 text-white flex justify-between items-center relative overflow-hidden shrink-0">
                            <div className="absolute top-0 right-0 w-24 h-24 bg-white/5 rounded-full -translate-y-1/2 translate-x-1/2"></div>
                            <h3 className="text-lg font-black uppercase tracking-tight relative z-10">{editItem?.id ? 'Modify' : 'Initialize'} {modalType}</h3>
                            <button onClick={closeModal} className="relative z-10 hover:rotate-90 transition-transform"><X className="w-6 h-6"/></button>
                        </div>
                        <form onSubmit={handleCrudSave} className="p-6 md:p-8 space-y-6 overflow-y-auto custom-scrollbar flex-1">
                            {modalType === 'PLAYER' && !editItem?.id && (
                                <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3 flex items-center justify-between gap-2 shadow-sm">
                                    <div className="flex items-center gap-2">
                                        <Info className="w-4 h-4 text-blue-600 shrink-0" />
                                        <p className="text-[9px] font-bold text-blue-800 uppercase tracking-wider leading-snug">
                                            Need custom fields, jersey info, or files?
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => { closeModal(); navigate(`/auction/${id}/register?mode=admin`); }}
                                        className="text-[9px] font-black uppercase tracking-wider px-2.5 py-1.5 rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-all shrink-0 whitespace-nowrap"
                                    >
                                        Full Form
                                    </button>
                                </div>
                            )}
                            <div>
                                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Identity Name</label>
                                <input required className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editItem?.name || ''} onChange={e => setEditItem({...editItem, name: e.target.value})} />
                            </div>
                            
                            {(modalType === 'TEAM' || modalType === 'PLAYER' || modalType === 'SPONSOR') && (
                                <div>
                                    <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Visual Asset</label>
                                    <div onClick={() => fileInputRef.current?.click()} className="w-full aspect-video bg-gray-50 border-2 border-dashed border-gray-200 rounded-2xl flex flex-col items-center justify-center cursor-pointer hover:bg-white hover:border-blue-400 transition-all overflow-hidden relative group">
                                        {previewImage ? (
                                            <MediaImage src={previewImage} className="w-full h-full object-contain p-4" referrerPolicy="no-referrer" />
                                        ) : (
                                            <div className="text-center">
                                                <Upload className="w-6 h-6 mx-auto mb-2 text-gray-300" />
                                                <p className="text-[9px] font-black text-gray-400 uppercase">Select Source</p>
                                            </div>
                                        )}
                                        <input ref={fileInputRef} type="file" className="hidden" accept="image/*" onChange={(e) => handleFileUpload(e, 'MODAL')} />
                                    </div>
                                </div>
                            )}

                            {modalType === 'TEAM' && (
                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Team Owner Name</label>
                                        <input 
                                            type="text" 
                                            className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" 
                                            value={editItem?.owner || editItem?.ownerName || ''} 
                                            onChange={e => setEditItem({...editItem, owner: e.target.value, ownerName: e.target.value})} 
                                            placeholder="e.g. Mukesh Ambani / Team Owner" 
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Owner Contact / Mobile Number</label>
                                        <input 
                                            type="tel" 
                                            className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" 
                                            value={editItem?.ownerPhone || ''} 
                                            onChange={e => setEditItem({...editItem, ownerPhone: e.target.value})} 
                                            placeholder="e.g. +91 9876543210" 
                                        />
                                    </div>

                                    {/* Team Captain Configuration & Search Player */}
                                    <div className="p-3.5 bg-slate-50 dark:bg-zinc-900/60 rounded-2xl border border-slate-200 dark:border-zinc-800 space-y-3">
                                        <div className="flex items-center justify-between">
                                            <label className="text-[10px] font-black text-blue-600 dark:text-blue-400 uppercase tracking-widest flex items-center gap-1.5">
                                                <Crown className="w-3.5 h-3.5 text-amber-500" /> Captain Selection
                                            </label>
                                            <span className="text-[8px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 border border-amber-400/30">
                                                {editItem?.captainName ? 'Player Captain' : (editItem?.isOwnerCaptain !== false && (editItem?.owner || editItem?.ownerName)) ? 'Owner Captain' : 'Unassigned'}
                                            </span>
                                        </div>

                                        {/* Toggle: Owner vs Player */}
                                        <div className="grid grid-cols-2 gap-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setEditItem({
                                                        ...editItem,
                                                        isOwnerCaptain: true,
                                                        captainId: '',
                                                        captainName: editItem?.owner || editItem?.ownerName || '',
                                                        captainPhoto: ''
                                                    });
                                                    setCaptainSearchQuery('');
                                                }}
                                                className={`py-2 px-2.5 rounded-xl text-[9px] font-black uppercase tracking-wider border flex items-center justify-center gap-1.5 transition-all ${
                                                    editItem?.isOwnerCaptain !== false && !editItem?.captainId
                                                        ? 'bg-amber-500 border-amber-500 text-black shadow-xs font-black'
                                                        : 'bg-white dark:bg-zinc-800 border-gray-200 dark:border-zinc-700 text-gray-500 hover:border-amber-400'
                                                }`}
                                            >
                                                <Shield className="w-3 h-3" /> Owner as Captain
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setEditItem({
                                                        ...editItem,
                                                        isOwnerCaptain: false
                                                    });
                                                }}
                                                className={`py-2 px-2.5 rounded-xl text-[9px] font-black uppercase tracking-wider border flex items-center justify-center gap-1.5 transition-all ${
                                                    editItem?.isOwnerCaptain === false || !!editItem?.captainId
                                                        ? 'bg-blue-600 border-blue-600 text-white shadow-xs font-black'
                                                        : 'bg-white dark:bg-zinc-800 border-gray-200 dark:border-zinc-700 text-gray-500 hover:border-blue-400'
                                                }`}
                                            >
                                                <User className="w-3 h-3" /> Search Player
                                            </button>
                                        </div>

                                        {/* Current Captain Card Display */}
                                        {editItem?.captainName ? (
                                            <div className="p-2.5 bg-white dark:bg-zinc-950 rounded-xl border border-blue-200 dark:border-blue-900/40 flex items-center justify-between shadow-xs">
                                                <div className="flex items-center gap-2.5 min-w-0">
                                                    <div className="w-8 h-8 rounded-full overflow-hidden bg-gray-100 dark:bg-zinc-800 border border-amber-400 shrink-0 flex items-center justify-center">
                                                        {editItem.captainPhoto ? (
                                                            <MediaImage
                                                                src={editItem.captainPhoto}
                                                                alt={editItem.captainName}
                                                                className="w-full h-full object-cover"
                                                                fallbackElement={<span className="font-black text-amber-500 text-xs">{(editItem.captainName[0] || 'C').toUpperCase()}</span>}
                                                            />
                                                        ) : (
                                                            <span className="font-black text-amber-500 text-xs">{(editItem.captainName[0] || 'C').toUpperCase()}</span>
                                                        )}
                                                    </div>
                                                    <div className="truncate">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="font-black text-xs uppercase text-gray-900 dark:text-white truncate">{editItem.captainName}</span>
                                                            <span className="px-1.5 py-0.2 bg-amber-500 text-black text-[7px] font-black rounded uppercase">Captain (C)</span>
                                                        </div>
                                                        <span className="text-[8px] text-gray-400 font-bold uppercase">Assigned Team Captain</span>
                                                    </div>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setEditItem({
                                                            ...editItem,
                                                            captainId: '',
                                                            captainName: '',
                                                            captainPhoto: '',
                                                            isOwnerCaptain: true
                                                        });
                                                    }}
                                                    className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-lg text-xs"
                                                    title="Remove assigned captain"
                                                >
                                                    <X className="w-3.5 h-3.5" />
                                                </button>
                                            </div>
                                        ) : editItem?.isOwnerCaptain !== false && (editItem?.owner || editItem?.ownerName) ? (
                                            <div className="p-2 bg-amber-50 dark:bg-amber-950/20 rounded-xl border border-amber-200 dark:border-amber-900/30 flex items-center gap-2 text-amber-800 dark:text-amber-300">
                                                <Shield className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                                <span className="text-[9px] font-black uppercase">
                                                    Owner ({editItem.owner || editItem.ownerName}) designated as Captain (C)
                                                </span>
                                            </div>
                                        ) : null}

                                        {/* Player Search Input & Results Dropdown */}
                                        {(!editItem?.captainName || editItem?.isOwnerCaptain === false) && (
                                            <div className="space-y-1.5">
                                                <div className="relative">
                                                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                                                    <input
                                                        type="text"
                                                        placeholder="Search player name, role, category..."
                                                        value={captainSearchQuery}
                                                        onChange={(e) => setCaptainSearchQuery(e.target.value)}
                                                        className="w-full pl-8 pr-7 py-2 bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-700 rounded-xl text-xs font-bold uppercase outline-none focus:border-blue-500 text-gray-800 dark:text-zinc-200"
                                                    />
                                                    {captainSearchQuery && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setCaptainSearchQuery('')}
                                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                                        >
                                                            <X className="w-3 h-3" />
                                                        </button>
                                                    )}
                                                </div>

                                                {/* Search Results */}
                                                {captainSearchQuery.trim() && (
                                                    <div className="max-h-36 overflow-y-auto space-y-1 p-1 bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800 rounded-xl custom-scrollbar shadow-sm">
                                                        {players.filter(p => 
                                                            p.name.toLowerCase().includes(captainSearchQuery.toLowerCase()) ||
                                                            p.role.toLowerCase().includes(captainSearchQuery.toLowerCase()) ||
                                                            p.category.toLowerCase().includes(captainSearchQuery.toLowerCase())
                                                        ).slice(0, 6).length === 0 ? (
                                                            <p className="text-[9px] text-gray-400 text-center py-2 uppercase font-bold">No players found</p>
                                                        ) : (
                                                            players.filter(p => 
                                                                p.name.toLowerCase().includes(captainSearchQuery.toLowerCase()) ||
                                                                p.role.toLowerCase().includes(captainSearchQuery.toLowerCase()) ||
                                                                p.category.toLowerCase().includes(captainSearchQuery.toLowerCase())
                                                            ).slice(0, 6).map(p => (
                                                                <div
                                                                    key={p.id}
                                                                    className="flex items-center justify-between p-1.5 rounded-lg hover:bg-blue-50 dark:hover:bg-zinc-800/80 transition-colors"
                                                                >
                                                                    <div className="flex items-center gap-2 min-w-0">
                                                                        <div className="w-6 h-6 rounded-full overflow-hidden bg-gray-100 shrink-0 border border-gray-200">
                                                                            {p.photoUrl ? (
                                                                                <MediaImage
                                                                                    src={p.photoUrl}
                                                                                    alt={p.name}
                                                                                    className="w-full h-full object-cover"
                                                                                    fallbackElement={
                                                                                        <span className="w-full h-full flex items-center justify-center text-[9px] font-bold text-gray-400">
                                                                                            {p.name[0]?.toUpperCase()}
                                                                                        </span>
                                                                                    }
                                                                                />
                                                                            ) : (
                                                                                <span className="w-full h-full flex items-center justify-center text-[9px] font-bold text-gray-400">
                                                                                    {p.name[0]?.toUpperCase()}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <div className="truncate">
                                                                            <p className="text-[10px] font-black uppercase text-gray-900 dark:text-white truncate">{p.name}</p>
                                                                            <p className="text-[7px] font-bold text-gray-400 uppercase">{p.role} • {p.category}</p>
                                                                        </div>
                                                                    </div>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            setEditItem({
                                                                                ...editItem,
                                                                                captainId: p.id,
                                                                                captainName: p.name,
                                                                                captainPhoto: p.photoUrl || '',
                                                                                isOwnerCaptain: false
                                                                            });
                                                                            setCaptainSearchQuery('');
                                                                        }}
                                                                        className="px-2 py-0.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-[8px] font-black uppercase tracking-wider shrink-0 active:scale-95 flex items-center gap-1"
                                                                    >
                                                                        <Crown className="w-2.5 h-2.5" /> Assign
                                                                    </button>
                                                                </div>
                                                            ))
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Assigned Purse (₹)</label>
                                        <input type="number" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editItem?.budget} onChange={e => setEditItem({...editItem, budget: Number(e.target.value)})} />
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Team Password</label>
                                        <input type="text" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-3 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editItem?.password || ''} onChange={e => setEditItem({...editItem, password: e.target.value.trim()})} placeholder="Set team access password" />
                                    </div>
                                    {editItem?.teamCode && (
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Team Registration ID</label>
                                            <input disabled className="w-full bg-gray-100 border-2 border-gray-200 rounded-xl px-4 py-3 font-black text-blue-600 opacity-60 cursor-not-allowed" value={editItem.teamCode} />
                                        </div>
                                    )}
                                </div>
                            )}

                            {modalType === 'CATEGORY' && (
                                <div className="space-y-4">
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Base Price (₹)</label>
                                            <input type="number" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-2.5 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editItem?.basePrice || 0} onChange={e => setEditItem({...editItem, basePrice: Number(e.target.value)})} />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Bid Increment (₹)</label>
                                            <input type="number" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-2.5 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editItem?.bidIncrement || 0} onChange={e => setEditItem({...editItem, bidIncrement: Number(e.target.value)})} />
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Min Per Team</label>
                                            <input type="number" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-2.5 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editItem?.minPerTeam || 0} onChange={e => setEditItem({...editItem, minPerTeam: Number(e.target.value)})} />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Max Per Team</label>
                                            <input type="number" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-2.5 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editItem?.maxPerTeam || 0} onChange={e => setEditItem({...editItem, maxPerTeam: Number(e.target.value)})} />
                                        </div>
                                    </div>
                                    <div>
                                        <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-2 ml-1">Bid Increment Slabs</label>
                                        <div className="space-y-2 max-h-32 overflow-y-auto custom-scrollbar p-2 bg-gray-50 rounded-xl border border-gray-100">
                                            {(editItem?.slabs || []).map((slab: any, idx: number) => (
                                                <div key={idx} className="flex gap-2 items-center">
                                                    <input type="number" placeholder="From" className="w-20 bg-white border border-gray-200 rounded-lg px-2 py-1 text-[10px] font-bold" value={slab.from} onChange={e => {
                                                        const newSlabs = [...(editItem.slabs || [])];
                                                        newSlabs[idx].from = Number(e.target.value);
                                                        setEditItem({...editItem, slabs: newSlabs});
                                                    }} />
                                                    <input type="number" placeholder="Incr" className="w-20 bg-white border border-gray-200 rounded-lg px-2 py-1 text-[10px] font-bold" value={slab.increment} onChange={e => {
                                                        const newSlabs = [...(editItem.slabs || [])];
                                                        newSlabs[idx].increment = Number(e.target.value);
                                                        setEditItem({...editItem, slabs: newSlabs});
                                                    }} />
                                                    <button type="button" onClick={() => {
                                                        const newSlabs = (editItem.slabs || []).filter((_: any, i: number) => i !== idx);
                                                        setEditItem({...editItem, slabs: newSlabs});
                                                    }} className="text-red-400 hover:text-red-600"><Trash2 className="w-3 h-3"/></button>
                                                </div>
                                            ))}
                                            <button type="button" onClick={() => {
                                                const newSlabs = [...(editItem.slabs || []), { from: 0, increment: 0 }];
                                                setEditItem({...editItem, slabs: newSlabs});
                                            }} className="w-full py-1 border border-dashed border-gray-300 rounded-lg text-[9px] font-black text-gray-400 uppercase hover:border-blue-400 hover:text-blue-500 transition-all">+ Add Slab</button>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {modalType === 'PLAYER' && (
                                <div className="space-y-4">
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        <div className="md:col-span-2">
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Current Status</label>
                                            <InPlaceDropdown
                                                value={editItem?.status || 'POOL'}
                                                onChange={val => setEditItem({...editItem, status: val})}
                                                options={['POOL', 'SOLD', 'UNSOLD']}
                                                fullWidth
                                                isDark={false}
                                                size="md"
                                                buttonClassName="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-2.5 font-bold text-gray-700 focus:bg-white focus:border-blue-400"
                                            />
                                        </div>
                                        
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Base Price (₹)</label>
                                            <input type="number" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-2.5 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editItem?.basePrice} onChange={e => setEditItem({...editItem, basePrice: Number(e.target.value)})} />
                                        </div>
                                        <div>
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Nationality</label>
                                            <input type="text" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-2.5 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editItem?.nationality} onChange={e => setEditItem({...editItem, nationality: e.target.value})} />
                                        </div>

                                        <div className="md:col-span-2">
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Category Assignment</label>
                                            <InPlaceDropdown
                                                value={editItem?.category || 'Standard'}
                                                onChange={val => setEditItem({...editItem, category: val})}
                                                options={Array.from(new Set(['Standard', ...(categories || []).map(c => c.name).filter(Boolean)]))}
                                                fullWidth
                                                isDark={false}
                                                size="md"
                                                buttonClassName="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-2.5 font-bold text-gray-700 focus:bg-white focus:border-blue-400"
                                            />
                                        </div>

                                        <div className="md:col-span-2">
                                            <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Role / Speciality</label>
                                            <InPlaceDropdown
                                                value={editItem?.role || 'All Rounder'}
                                                onChange={val => setEditItem({...editItem, role: val})}
                                                options={roles.length > 0 ? roles.map(role => role.name) : ['Batsman', 'Bowler', 'All Rounder', 'Wicketkeeper']}
                                                fullWidth
                                                isDark={false}
                                                size="md"
                                                buttonClassName="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-2.5 font-bold text-gray-700 focus:bg-white focus:border-blue-400"
                                            />
                                        </div>
                                    </div>

                                    {editItem?.status === 'SOLD' && (
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-gray-100">
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Sold To Team (Reassign)</label>
                                                <select
                                                    className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-2.5 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all"
                                                    value={String(teams.find(t =>
                                                        (editItem?.soldToId && String(t.id) === String(editItem.soldToId)) ||
                                                        (editItem?.teamId && String(t.id) === String(editItem.teamId)) ||
                                                        t.name === editItem?.soldTo ||
                                                        String(t.id) === String(editItem?.soldTo)
                                                    )?.id || '')}
                                                    onChange={e => {
                                                        const chosenTeam = teams.find(t => String(t.id) === e.target.value);
                                                        if (chosenTeam) {
                                                            setEditItem({
                                                                ...editItem,
                                                                soldTo: chosenTeam.name,
                                                                soldToId: String(chosenTeam.id),
                                                                teamId: String(chosenTeam.id)
                                                            });
                                                        } else {
                                                            setEditItem({
                                                                ...editItem,
                                                                soldTo: '',
                                                                soldToId: '',
                                                                teamId: ''
                                                            });
                                                        }
                                                    }}
                                                >
                                                    <option value="">-- Select Team --</option>
                                                    {teams.map(t => (
                                                        <option key={t.id} value={String(t.id)}>{t.name}</option>
                                                    ))}
                                                </select>
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Sold Price (₹)</label>
                                                <input type="number" className="w-full bg-gray-50 border-2 border-gray-100 rounded-xl px-4 py-2.5 font-bold text-gray-700 focus:bg-white focus:border-blue-400 outline-none transition-all" value={editItem?.soldPrice ?? 0} onChange={e => setEditItem({...editItem, soldPrice: Number(e.target.value)})} />
                                            </div>
                                        </div>
                                    )}

                                    {/* Link Registration Record by Phone or Name (recovers old jersey & form fields) */}
                                    {registrations.length > 0 && (() => {
                                        const applyRegistrationToEdit = (chosenReg: RegisteredPlayer, forceOverwriteMissingOnly: boolean = true) => {
                                            const customUpdates: Record<string, any> = {};
                                            (regConfig.customFields || []).forEach(cf => {
                                                const regVal = (chosenReg as any)[cf.id];
                                                const curVal = editItem?.[cf.id];
                                                if (regVal !== undefined && String(regVal).trim() !== '') {
                                                    if (!forceOverwriteMissingOnly || curVal === undefined || String(curVal).trim() === '') {
                                                        customUpdates[cf.id] = regVal;
                                                    }
                                                }
                                            });
                                            setEditItem((prev: any) => ({
                                                ...prev,
                                                registrationId: chosenReg.id,
                                                _linkedRegId: chosenReg.id,
                                                playerNumber: prev?.playerNumber || chosenReg.playerNumber || '',
                                                mobile: prev?.mobile || chosenReg.mobile || '',
                                                dob: prev?.dob || chosenReg.dob || '',
                                                gender: prev?.gender || chosenReg.gender || '',
                                                jerseyName: prev?.jerseyName || (chosenReg as any).jerseyName || '',
                                                jerseyNumber: (prev?.jerseyNumber !== undefined && String(prev.jerseyNumber).trim() !== '') ? prev.jerseyNumber : ((chosenReg as any).jerseyNumber ?? ''),
                                                jerseySize: prev?.jerseySize || (chosenReg as any).jerseySize || '',
                                                ...customUpdates
                                            }));
                                            if (!previewImage && !editItem?.photoUrl && chosenReg.profilePic) {
                                                setPreviewImage(chosenReg.profilePic);
                                            }
                                        };

                                        const currentlyLinked = registrations.find(r => String(r.id) === String(editItem?.registrationId || editItem?._linkedRegId || ''));
                                        const rq = regLinkSearch.trim().toLowerCase();
                                        const rqDigits = normalizePhone10(regLinkSearch);
                                        const filteredRegChoices = [...registrations]
                                            .filter(r => {
                                                if (!rq) return true;
                                                const rPhone = normalizePhone10(r.mobile);
                                                return (
                                                    String(r.fullName || '').toLowerCase().includes(rq) ||
                                                    String(r.mobile || '').toLowerCase().includes(rq) ||
                                                    (rqDigits.length >= 3 && rPhone.includes(rqDigits)) ||
                                                    String((r as any).jerseyName || '').toLowerCase().includes(rq) ||
                                                    String(r.playerNumber || '').includes(rq)
                                                );
                                            })
                                            .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || '')));

                                        return (
                                            <div className={`p-4 border rounded-2xl space-y-2.5 ${currentlyLinked ? 'bg-blue-50/70 border-blue-200' : 'bg-rose-50/70 border-rose-200'}`}>
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <p className={`text-[10px] font-black uppercase tracking-widest ${currentlyLinked ? 'text-blue-700' : 'text-rose-700'}`}>
                                                        {currentlyLinked
                                                            ? `Linked: ${currentlyLinked.fullName}${currentlyLinked.mobile ? ` • ${currentlyLinked.mobile}` : ''}`
                                                            : 'Link Registration by Phone or Name (Recover Old Details)'}
                                                    </p>
                                                    <div className="flex items-center gap-1.5">
                                                        {currentlyLinked?.playerNumber && (
                                                            <span className="text-[9px] font-black px-2 py-0.5 rounded bg-white border border-blue-200 text-blue-700">
                                                                #{currentlyLinked.playerNumber}
                                                            </span>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const match = currentlyLinked || findPlayerRegistration({
                                                                    id: editItem?.id,
                                                                    registrationId: editItem?.registrationId,
                                                                    name: editItem?._originalName || editItem?.name,
                                                                    mobile: editItem?.mobile,
                                                                    playerNumber: editItem?.playerNumber
                                                                }, registrations);
                                                                if (match) {
                                                                    applyRegistrationToEdit(match, true);
                                                                    showNotification(`Auto-filled missing details from ${match.fullName}`, "success");
                                                                } else {
                                                                    showNotification("Enter player's mobile number below or select from dropdown to auto-fill.", "error");
                                                                }
                                                            }}
                                                            className="text-[9px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white"
                                                        >
                                                            Auto-Fill Missing Details
                                                        </button>
                                                    </div>
                                                </div>
                                                <div className="relative">
                                                    <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                                    <input
                                                        type="text"
                                                        placeholder="Filter registrations by Phone Number or Name..."
                                                        value={regLinkSearch}
                                                        onChange={e => setRegLinkSearch(e.target.value)}
                                                        className="w-full bg-white border border-gray-200 rounded-xl pl-8 pr-3 py-1.5 text-xs font-bold text-gray-700 focus:border-blue-400 outline-none"
                                                    />
                                                </div>
                                                <select
                                                    className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:border-blue-400 outline-none"
                                                    value={String(editItem?.registrationId || editItem?._linkedRegId || '')}
                                                    onChange={e => {
                                                        const chosenId = e.target.value;
                                                        const chosenReg = registrations.find(r => String(r.id) === String(chosenId));
                                                        if (!chosenReg) {
                                                            setEditItem({ ...editItem, registrationId: '', _linkedRegId: '' });
                                                            return;
                                                        }
                                                        applyRegistrationToEdit(chosenReg, true);
                                                    }}
                                                >
                                                    <option value="">-- Select Registered Player ({filteredRegChoices.length}) --</option>
                                                    {filteredRegChoices.map(r => (
                                                        <option key={r.id} value={r.id}>
                                                            {r.mobile ? `${r.mobile} • ` : ''}{r.fullName}{r.playerNumber ? ` (#${r.playerNumber})` : ''}{(r as any).jerseyName ? ` • Jersey: ${(r as any).jerseyName}` : ''}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        );
                                    })()}

                                    {/* Jersey Details */}
                                    <div className="p-4 bg-amber-50/60 border border-amber-200/80 rounded-2xl space-y-3">
                                        <p className="text-[10px] font-black text-amber-800 uppercase tracking-widest flex items-center gap-1.5">
                                            Jersey Details
                                        </p>
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1 ml-1">Jersey Name</label>
                                                <input type="text" placeholder="e.g. KOHLI" className="w-full bg-white border border-amber-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:border-blue-400 outline-none" value={editItem?.jerseyName || ''} onChange={e => setEditItem({...editItem, jerseyName: e.target.value})} />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1 ml-1">Jersey Number</label>
                                                <input type="text" placeholder="e.g. 18" className="w-full bg-white border border-amber-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:border-blue-400 outline-none" value={editItem?.jerseyNumber ?? ''} onChange={e => setEditItem({...editItem, jerseyNumber: e.target.value})} />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1 ml-1">Jersey Size</label>
                                                <input type="text" placeholder="S / M / L / XL / XXL" className="w-full bg-white border border-amber-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:border-blue-400 outline-none" value={editItem?.jerseySize || ''} onChange={e => setEditItem({...editItem, jerseySize: e.target.value})} />
                                            </div>
                                        </div>
                                    </div>

                                    {/* Contact & Registration Details */}
                                    <div className="p-4 bg-gray-50 border border-gray-200/80 rounded-2xl space-y-3">
                                        <p className="text-[10px] font-black text-gray-500 uppercase tracking-widest">
                                            Contact &amp; Registry Info (Enter Phone to Auto-Link &amp; Fill)
                                        </p>
                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Player #</label>
                                                <input type="text" className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:border-blue-400 outline-none" value={editItem?.playerNumber ?? ''} onChange={e => setEditItem({...editItem, playerNumber: e.target.value})} />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Mobile</label>
                                                <input
                                                    type="text"
                                                    placeholder="10-digit phone"
                                                    className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:border-blue-400 outline-none"
                                                    value={editItem?.mobile || ''}
                                                    onChange={e => {
                                                        const val = e.target.value;
                                                        const pNorm = normalizePhone10(val);
                                                        let updated: any = { ...editItem, mobile: val };
                                                        if (pNorm.length >= 10) {
                                                            const phoneMatches = registrations.filter(r => normalizePhone10(r.mobile) === pNorm);
                                                            if (phoneMatches.length === 1) {
                                                                const mReg = phoneMatches[0];
                                                                updated.registrationId = mReg.id;
                                                                updated._linkedRegId = mReg.id;
                                                                if (!updated.playerNumber && mReg.playerNumber) updated.playerNumber = mReg.playerNumber;
                                                                if (!updated.dob && mReg.dob) updated.dob = mReg.dob;
                                                                if (!updated.gender && mReg.gender) updated.gender = mReg.gender;
                                                                if (!updated.jerseyName && (mReg as any).jerseyName) updated.jerseyName = (mReg as any).jerseyName;
                                                                if ((updated.jerseyNumber === undefined || String(updated.jerseyNumber).trim() === '') && (mReg as any).jerseyNumber !== undefined) updated.jerseyNumber = (mReg as any).jerseyNumber;
                                                                if (!updated.jerseySize && (mReg as any).jerseySize) updated.jerseySize = (mReg as any).jerseySize;
                                                                (regConfig.customFields || []).forEach(cf => {
                                                                    if ((updated[cf.id] === undefined || String(updated[cf.id]).trim() === '') && (mReg as any)[cf.id] !== undefined) {
                                                                        updated[cf.id] = (mReg as any)[cf.id];
                                                                    }
                                                                });
                                                                if (!previewImage && !updated.photoUrl && mReg.profilePic) {
                                                                    setPreviewImage(mReg.profilePic);
                                                                }
                                                                showNotification(`Auto-linked phone to ${mReg.fullName} & filled missing details!`, "success");
                                                            }
                                                        }
                                                        setEditItem(updated);
                                                    }}
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">DOB</label>
                                                <input type="text" className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:border-blue-400 outline-none" value={editItem?.dob || ''} onChange={e => setEditItem({...editItem, dob: e.target.value})} />
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1 ml-1">Gender</label>
                                                <input type="text" className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:border-blue-400 outline-none" value={editItem?.gender || ''} onChange={e => setEditItem({...editItem, gender: e.target.value})} />
                                            </div>
                                        </div>

                                        {(regConfig.customFields || []).length > 0 && (
                                            <div className="pt-3 border-t border-gray-200/80 grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                {regConfig.customFields.map((cf, cfIdx) => (
                                                    <div key={`${cf.id || 'cf'}-${cfIdx}`}>
                                                        <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-1 ml-1">{cf.label}</label>
                                                        {cf.type === 'select' && Array.isArray(cf.options) && cf.options.length > 0 ? (
                                                            <select
                                                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:border-blue-400 outline-none"
                                                                value={editItem?.[cf.id] || ''}
                                                                onChange={e => setEditItem({...editItem, [cf.id]: e.target.value})}
                                                            >
                                                                <option value="">Select {cf.label}</option>
                                                                {cf.options.map((opt: string, optIdx: number) => (
                                                                    <option key={`${opt}-${optIdx}`} value={opt}>{opt}</option>
                                                                ))}
                                                            </select>
                                                        ) : (
                                                            <input
                                                                type={cf.type === 'number' ? 'number' : 'text'}
                                                                className="w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-700 focus:border-blue-400 outline-none"
                                                                value={editItem?.[cf.id] ?? ''}
                                                                onChange={e => setEditItem({...editItem, [cf.id]: e.target.value})}
                                                            />
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            <button type="submit" className="w-full bg-blue-600 hover:bg-blue-700 text-white font-black py-4 rounded-2xl shadow-xl transition-all uppercase text-xs tracking-widest active:scale-95">
                                {editItem?.id ? `Save ${modalType}` : `Create ${modalType}`}
                            </button>
                        </form>
                    </div>
                </div>
            )}
            {showRegModal && selectedReg && (
                <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[100] flex items-center justify-center p-4 overflow-y-auto">
                    <div className="bg-white rounded-[3rem] w-full max-w-4xl overflow-hidden shadow-2xl border border-white/20 animate-fade-in my-8">
                        {/* Header */}
                        <div className="p-8 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                            <div className="flex items-center gap-4">
                                <div className="p-3 bg-blue-600 rounded-2xl text-white shadow-lg shadow-blue-600/20">
                                    <User className="w-6 h-6" />
                                </div>
                                <div>
                                    <h3 className="text-2xl font-black text-gray-800 uppercase tracking-tighter">Registration Details</h3>
                                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Review and manage player enrollment</p>
                                </div>
                            </div>
                            <button 
                                onClick={() => {
                                    setShowRegModal(false);
                                    setIsEditingReg(false);
                                }} 
                                className="p-4 hover:bg-gray-100 rounded-2xl transition-all text-gray-400 hover:text-gray-600"
                            >
                                <X className="w-6 h-6" />
                            </button>
                        </div>

                        <div className="p-8 grid grid-cols-1 md:grid-cols-2 gap-8 max-h-[60vh] overflow-y-auto custom-scrollbar">
                            {/* Left Column: Profile & Basic Info */}
                            <div className="space-y-6">
                                <div className="relative group">
                                    <div className="aspect-square rounded-[2.5rem] overflow-hidden border-4 border-gray-50 shadow-xl cursor-pointer group bg-gray-50 flex items-center justify-center"
                                         onClick={() => setOverlayImage({ url: selectedReg.profilePic, title: selectedReg.fullName, type: 'REGISTRATION', id: selectedReg.id, field: 'profilePic' })}
                                    >
                                        {selectedReg.profilePic ? (
                                            <MediaImage
                                                src={selectedReg.profilePic}
                                                className="w-full h-full object-cover"
                                                alt="Profile"
                                                referrerPolicy="no-referrer"
                                                fallbackElement={<User className="w-20 h-20 text-gray-300" />}
                                            />
                                        ) : (
                                            <User className="w-20 h-20 text-gray-300" />
                                        )}
                                        <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center">
                                            <Eye className="w-10 h-10 text-white drop-shadow-lg" />
                                        </div>
                                    </div>
                                    <button 
                                        onClick={() => setOverlayImage({ url: selectedReg.profilePic, title: selectedReg.fullName, type: 'REGISTRATION', id: selectedReg.id, field: 'profilePic' })}
                                        className="absolute bottom-4 right-4 p-3 bg-white/90 backdrop-blur shadow-lg rounded-xl text-gray-600 hover:text-blue-600 transition-all opacity-0 group-hover:opacity-100"
                                    >
                                        <Eye className="w-5 h-5" />
                                    </button>
                                </div>

                                <div className="space-y-4">
                                    <div className="p-6 bg-gray-50 rounded-[2rem] border border-gray-100">
                                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-4">Basic Information</p>
                                        <div className="space-y-4">
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Full Name</label>
                                                <div className="flex items-center gap-3">
                                                    {isEditingReg ? (
                                                        <input 
                                                            className="w-full bg-white border border-gray-200 rounded-xl px-4 py-2 text-sm font-bold"
                                                            value={selectedReg.fullName}
                                                            onChange={e => setSelectedReg({...selectedReg, fullName: e.target.value})}
                                                        />
                                                    ) : (
                                                        <div className="flex items-center gap-3">
                                                            <p className="text-sm font-black text-gray-800 uppercase">{selectedReg.fullName}</p>
                                                            {selectedReg.isCaptain && (
                                                                <span className="bg-amber-100 text-amber-600 px-3 py-1 rounded-lg text-[9px] font-black uppercase tracking-widest border border-amber-200 flex items-center gap-1">
                                                                    <ShieldCheck className="w-3 h-3" /> Captain
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                            <div>
                                                <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">Mobile Number</label>
                                                {isEditingReg ? (
                                                    <input 
                                                        className="w-full bg-white border border-gray-200 rounded-xl px-4 py-2 text-sm font-bold"
                                                        value={selectedReg.mobile}
                                                        onChange={e => setSelectedReg({...selectedReg, mobile: e.target.value})}
                                                    />
                                                ) : (
                                                    <p className="text-sm font-black text-gray-800">{selectedReg.mobile}</p>
                                                )}
                                            </div>
                                            <div className="space-y-4">
                                                <div>
                                                    <label className="block text-[10px] font-black text-gray-400 uppercase mb-2">Player Type</label>
                                                    {isEditingReg ? (
                                                        <div className="flex flex-wrap gap-2">
                                                            {roles.map(r => (
                                                                <button
                                                                    key={r.id}
                                                                    type="button"
                                                                    onClick={() => setSelectedReg({...selectedReg, playerType: r.name})}
                                                                    className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${selectedReg.playerType === r.name ? 'bg-blue-600 border-blue-600 text-white shadow-lg shadow-blue-600/20' : 'bg-gray-50 border-gray-100 text-gray-400 hover:border-blue-200'}`}
                                                                >
                                                                    {r.name}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <p className="text-sm font-black text-gray-800 uppercase">{selectedReg.playerType}</p>
                                                    )}
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-black text-gray-400 uppercase mb-2">Gender</label>
                                                    {isEditingReg ? (
                                                        <div className="flex gap-2">
                                                            {['Male', 'Female', 'Other'].map(g => (
                                                                <button
                                                                    key={g}
                                                                    type="button"
                                                                    onClick={() => setSelectedReg({...selectedReg, gender: g})}
                                                                    className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${selectedReg.gender === g ? 'bg-blue-600 border-blue-600 text-white shadow-lg shadow-blue-600/20' : 'bg-gray-50 border-gray-100 text-gray-400 hover:border-blue-200'}`}
                                                                >
                                                                    {g}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <p className="text-sm font-black text-gray-800 uppercase">{selectedReg.gender}</p>
                                                    )}
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-black text-gray-400 uppercase mb-2">Category</label>
                                                    {isEditingReg ? (
                                                        <div className="flex flex-wrap gap-2">
                                                            {Array.from(new Set(['Standard', ...(categories || []).map(c => c.name).filter(Boolean)])).map((cat, idx) => (
                                                                <button
                                                                    key={`cat-btn-${cat}-${idx}`}
                                                                    type="button"
                                                                    onClick={() => setSelectedReg({...selectedReg, category: cat})}
                                                                    className={`px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${selectedReg.category === cat || (!selectedReg.category && cat === 'Standard') ? 'bg-blue-600 border-blue-600 text-white shadow-lg shadow-blue-600/20' : 'bg-gray-50 border-gray-100 text-gray-400 hover:border-blue-200'}`}
                                                                >
                                                                    {cat}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <p className="text-sm font-black text-gray-800 uppercase">{selectedReg.category || 'Standard'}</p>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Right Column: Payment & Custom Fields */}
                            <div className="space-y-6">
                                <div className="p-6 bg-gray-50 rounded-[2rem] border border-gray-100 space-y-3">
                                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest">Payment Verification</p>
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        {selectedReg.paymentStatus === 'PAID' || selectedReg.paymentStatus === 'COMPLETED' ? (
                                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200 tabular-nums">
                                                <Check className="w-3.5 h-3.5" />
                                                Payment Received{(selectedReg.amountPaid || selectedReg.finalFeePaid || selectedReg.amountExpected) ? ` · ₹${selectedReg.amountPaid || selectedReg.finalFeePaid || selectedReg.amountExpected}` : ''}
                                            </span>
                                        ) : selectedReg.isDraft || selectedReg.paymentStatus === 'PENDING_PAYMENT' || selectedReg.paymentStatus === 'FAILED' ? (
                                            <span className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${selectedReg.paymentStatus === 'FAILED' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                                                <FileText className="w-3.5 h-3.5" />
                                                {selectedReg.paymentStatus === 'FAILED' ? 'Draft · Payment Failed' : 'Draft · Payment Pending'}
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-50 text-blue-600 border border-blue-200">
                                                {selectedReg.paymentStatus === 'ADMIN_EXEMPT' ? 'Admin Exempt' : 'Free'}
                                            </span>
                                        )}
                                    </div>
                                    {selectedReg.lastPaymentError && selectedReg.paymentStatus !== 'PAID' && (
                                        <p className="text-[10px] font-bold text-red-600">{selectedReg.lastPaymentError}</p>
                                    )}
                                    {selectedReg.razorpayPaymentId && (
                                        <p className="text-[10px] font-black text-blue-600 uppercase tracking-widest">ID: {selectedReg.razorpayPaymentId}</p>
                                    )}
                                    {selectedReg.paymentScreenshot && (
                                        <div 
                                            className="relative group aspect-video rounded-2xl overflow-hidden border-2 border-gray-200 shadow-sm cursor-pointer mt-2"
                                            onClick={() => setOverlayImage({ url: selectedReg.paymentScreenshot, title: selectedReg.fullName, type: 'REGISTRATION', id: selectedReg.id, field: 'paymentScreenshot' })}
                                        >
                                            <MediaImage src={selectedReg.paymentScreenshot} className="w-full h-full object-cover" alt="Payment" referrerPolicy="no-referrer" />
                                            <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all">
                                                <Eye className="w-8 h-8 text-white" />
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className="p-6 bg-gray-50 rounded-[2rem] border border-gray-100">
                                    <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-4">Attributes & Custom Fields</p>
                                    <div className="space-y-4">
                                        {regConfig.customFields.map(field => (
                                            <div key={field.id}>
                                                <label className="block text-[10px] font-black text-gray-400 uppercase mb-1">{field.label}</label>
                                                {isEditingReg ? (
                                                    <input 
                                                        className="w-full bg-white border border-gray-200 rounded-xl px-4 py-2 text-sm font-bold"
                                                        value={selectedReg[field.id] || ''}
                                                        onChange={e => setSelectedReg({...selectedReg, [field.id]: e.target.value})}
                                                    />
                                                ) : (
                                                    <p className="text-sm font-black text-gray-800 uppercase">{selectedReg[field.id] || 'N/A'}</p>
                                                )}
                                            </div>
                                        ))}
                                        {(regConfig.customFields || []).length === 0 && (
                                            <p className="text-[10px] font-bold text-gray-400 uppercase italic">No custom fields defined</p>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Footer Actions */}
                        <div className="p-8 bg-gray-50 border-t border-gray-100 flex flex-wrap gap-4 justify-between items-center">
                            <div className="flex gap-3">
                                <button 
                                    onClick={() => {
                                        const data = JSON.stringify(selectedReg, null, 2);
                                        const blob = new Blob([data], { type: 'application/json' });
                                        const url = URL.createObjectURL(blob);
                                        const a = document.createElement('a');
                                        a.href = url;
                                        a.download = `registration_${selectedReg.fullName.replace(/\s+/g, '_')}.json`;
                                        a.click();
                                    }}
                                    className="px-6 py-3 bg-white border border-gray-200 text-gray-600 rounded-2xl text-[10px] font-black uppercase tracking-widest flex items-center gap-2 hover:bg-gray-50 transition-all"
                                >
                                    <Download className="w-4 h-4" /> Download Info
                                </button>
                            </div>
                            
                            <div className="flex gap-3">
                                {isEditingReg ? (
                                    <>
                                        <button 
                                            onClick={() => setIsEditingReg(false)}
                                            className="px-8 py-3 bg-gray-200 text-gray-600 rounded-2xl text-[10px] font-black uppercase tracking-widest"
                                        >
                                            Cancel
                                        </button>
                                        <button 
                                            onClick={() => handleUpdateRegistration(selectedReg)}
                                            className="px-8 py-3 bg-blue-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-blue-600/20"
                                        >
                                            Save Changes
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <button 
                                            onClick={() => setIsEditingReg(true)}
                                            className="px-8 py-3 bg-white border border-gray-200 text-gray-600 rounded-2xl text-[10px] font-black uppercase tracking-widest flex items-center gap-2 hover:bg-gray-50 transition-all"
                                        >
                                            <Edit className="w-4 h-4" /> Edit Fields
                                        </button>
                                        {selectedReg.status === 'PENDING' ? (
                                            <button 
                                                onClick={() => {
                                                    handleApproveAndAdd(selectedReg);
                                                    setShowRegModal(false);
                                                }}
                                                className="px-8 py-3 bg-green-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-green-600/20"
                                            >
                                                Approve & Add to Pool
                                            </button>
                                        ) : (
                                            <button 
                                                onClick={() => {
                                                    handleRevertToPending(selectedReg.id);
                                                    setShowRegModal(false);
                                                }}
                                                className="px-8 py-3 bg-yellow-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest shadow-lg shadow-yellow-600/20"
                                            >
                                                Revert to Pending
                                            </button>
                                        )}
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
            {/* Image Overlay Popup */}
            {overlayImage && (
                <div className="fixed inset-0 bg-black/95 backdrop-blur-xl z-[200] flex flex-col items-center justify-center p-4 md:p-12 animate-fade-in">
                    {/* Controls Header */}
                    <div className="absolute top-0 left-0 right-0 p-6 flex justify-between items-center bg-gradient-to-b from-black/60 to-transparent">
                        <div className="flex flex-col">
                            <h3 className="text-white font-black uppercase tracking-widest text-sm">{overlayImage.title}</h3>
                            <p className="text-white/40 text-[10px] font-bold uppercase tracking-widest">Full Screen Preview</p>
                        </div>
                        <div className="flex items-center gap-3">
                            <button 
                                onClick={() => {
                                    const link = document.createElement('a');
                                    link.href = overlayImage.url;
                                    link.download = `${overlayImage.title.replace(/\s+/g, '_')}_${overlayImage.field}.jpg`;
                                    link.click();
                                }}
                                className="p-3 bg-white text-gray-900 rounded-xl transition-all shadow-lg flex items-center gap-2 text-[10px] font-black uppercase tracking-widest hover:bg-gray-100"
                            >
                                <Download className="w-4 h-4" /> <span className="hidden sm:inline">Download</span>
                            </button>
                            <button 
                                onClick={() => overlayInputRef.current?.click()}
                                className="p-3 bg-white text-blue-600 rounded-xl transition-all shadow-lg flex items-center gap-2 text-[10px] font-black uppercase tracking-widest hover:bg-gray-100"
                            >
                                <RefreshCw className="w-4 h-4" /> <span className="hidden sm:inline">Update</span>
                            </button>
                            <button 
                                onClick={() => setOverlayImage(null)}
                                className="p-3 bg-white text-red-600 rounded-xl transition-all shadow-lg hover:bg-red-50"
                            >
                                <X className="w-6 h-6" />
                            </button>
                        </div>
                    </div>

                    {/* Image Container */}
                    <div className="w-full h-full flex items-center justify-center overflow-hidden">
                        {overlayImage.url ? (
                            <MediaImage 
                                src={overlayImage.url} 
                                highRes
                                className="max-w-full max-h-full object-contain shadow-2xl rounded-lg"
                                alt="Preview"
                                referrerPolicy="no-referrer"
                                fallbackElement={
                                    <div className="flex flex-col items-center gap-3 text-white/40 px-6 text-center">
                                        <UserX className="w-20 h-20" />
                                        <p className="font-black uppercase tracking-widest text-sm text-white/70">Photo Temporarily Unavailable</p>
                                        <p className="text-xs text-white/50 max-w-sm">This photo could not be fetched right now. Please try again shortly or replace it using Edit Image.</p>
                                    </div>
                                }
                            />
                        ) : (
                            <div className="flex flex-col items-center gap-4 text-white/20">
                                <UserX className="w-24 h-24" />
                                <p className="font-black uppercase tracking-widest">No Image Available</p>
                            </div>
                        )}
                    </div>

                    <input 
                        type="file" 
                        ref={overlayInputRef} 
                        className="hidden" 
                        accept="image/*" 
                        onChange={(e) => handleFileUpload(e, 'OVERLAY')}
                    />
                </div>
            )}
            {/* PDF Generation Overlay */}
            {isGeneratingPDF && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-md z-[200] flex items-center justify-center p-4">
                    <div className="bg-white rounded-[3rem] p-12 max-w-md w-full text-center space-y-8 shadow-2xl">
                        <div className="relative inline-block">
                            <div className="w-32 h-32 rounded-full border-4 border-gray-100 flex items-center justify-center">
                                <FileDown className="w-12 h-12 text-blue-600 animate-bounce" />
                            </div>
                            <svg className="absolute inset-0 w-32 h-32 -rotate-90">
                                <circle
                                    cx="64"
                                    cy="64"
                                    r="60"
                                    fill="none"
                                    stroke="#3b82f6"
                                    strokeWidth="8"
                                    strokeDasharray={2 * Math.PI * 60}
                                    strokeDashoffset={2 * Math.PI * 60 * (1 - pdfProgress / 100)}
                                    className="transition-all duration-300"
                                />
                            </svg>
                        </div>
                        <div>
                            <h3 className="text-2xl font-black text-gray-800 uppercase tracking-tighter">Forging PDF Registry</h3>
                            <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mt-2">Processing {registrations.length} Warriors...</p>
                        </div>
                        <div className="bg-gray-50 rounded-2xl p-4">
                            <div className="flex justify-between text-[10px] font-black uppercase tracking-widest text-blue-600 mb-2">
                                <span>Progress</span>
                                <span>{pdfProgress}%</span>
                            </div>
                            <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                                <div 
                                    className="h-full bg-blue-600 transition-all duration-300"
                                    style={{ width: `${pdfProgress}%` }}
                                />
                            </div>
                        </div>
                        <button 
                            onClick={() => {
                                isPdfCancelled.current = true;
                            }}
                            className="w-full py-4 rounded-2xl bg-gray-100 text-gray-400 text-xs font-black uppercase tracking-[0.2em] hover:bg-red-50 hover:text-red-500 transition-all active:scale-95"
                        >
                            Cancel Export
                        </button>
                    </div>
                </div>
            )}

            {/* NOTIFICATION BANNER */}
            {notification && (
                <div className={`fixed top-4 right-4 z-[300] p-4 rounded-lg shadow-2xl border flex items-center gap-3 max-w-md animate-in fade-in slide-in-from-top-4 duration-300 ${notification.type === 'error' ? 'bg-red-900 border-red-500 text-white' : 'bg-green-900 border-green-500 text-white'}`}>
                    {notification.type === 'error' ? <XCircle className="w-5 h-5 text-red-400" /> : <CheckCircle className="w-5 h-5 text-green-400" />}
                    <span className="text-sm font-bold">{notification.message}</span>
                    <button onClick={() => setNotification(null)} className="ml-auto hover:text-gray-300"><X className="w-4 h-4"/></button>
                </div>
            )}

            {/* CUSTOM CONFIRMATION MODAL */}
            {confirmAction && (
                <div className="fixed inset-0 z-[310] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-300">
                    <div className={`rounded-3xl p-8 max-w-sm w-full shadow-2xl border ${isDark ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-gray-100'}`}>
                        <div className={`flex items-center gap-4 mb-6 ${isDark ? 'text-accent' : 'text-amber-500'}`}>
                            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${isDark ? 'bg-accent/10' : 'bg-amber-50'}`}>
                                <AlertTriangle className="w-6 h-6" />
                            </div>
                            <h3 className={`text-xl font-black uppercase tracking-tighter ${isDark ? 'text-white' : 'text-gray-800'}`}>{confirmAction.title}</h3>
                        </div>
                        <p className={`text-sm font-bold mb-8 leading-relaxed ${isDark ? 'text-zinc-400' : 'text-gray-500'}`}>{confirmAction.message}</p>
                        <div className="flex gap-3">
                            <button 
                                onClick={() => setConfirmAction(null)}
                                className={`flex-1 py-4 rounded-2xl text-xs font-black uppercase tracking-widest transition-all ${isDark ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-500' : 'bg-gray-100 hover:bg-gray-200 text-gray-400'}`}
                            >
                                Cancel
                            </button>
                            <button 
                                onClick={confirmAction.onConfirm}
                                className={`flex-1 py-4 rounded-2xl text-white text-xs font-black uppercase tracking-widest transition-all shadow-lg bg-accent text-primary shadow-accent/20 hover:bg-white`}
                            >
                                Confirm
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* SQUAD POSTER GENERATOR MODAL */}
            <TeamPosterModal
                isOpen={showPosterModal}
                onClose={() => setShowPosterModal(false)}
                teams={teams}
                allPlayers={players}
                initialTeamId={modalTeamId}
                tournamentName={auction?.fullTournamentName || auction?.title || settingsForm.fullTournamentName || settingsForm.title || 'Official Championship'}
                registrations={registrations}
                systemLogoUrl={systemBranding.logo}
            />

            {/* TEAM SQUAD PDF EXPORT MODAL */}
            <TeamPdfExportModal
                isOpen={showPdfModal}
                onClose={() => setShowPdfModal(false)}
                teams={teams}
                allPlayers={players}
                initialTeamId={modalTeamId}
                tournamentName={auction?.fullTournamentName || auction?.title || settingsForm.fullTournamentName || settingsForm.title || 'Official Squad Roster'}
                registrations={registrations}
                registrationConfig={regConfig}
                systemLogoUrl={systemBranding.logo}
            />

            {/* SQUAD PHOTO CARDS PDF EXPORT MODAL */}
            <TeamPhotoPdfExportModal
                isOpen={showPhotoPdfModal}
                onClose={() => setShowPhotoPdfModal(false)}
                teams={teams}
                allPlayers={players}
                initialTeamId={modalTeamId}
                tournamentName={auction?.fullTournamentName || auction?.title || settingsForm.fullTournamentName || settingsForm.title || 'Official Championship'}
                registrations={registrations}
                registrationConfig={regConfig}
                systemLogoUrl={systemBranding.logo}
            />

            {/* AUCTION AWARDS & LEADERBOARD MODAL */}
            <AuctionAwardsModal
                isOpen={showAwardsModal}
                onClose={() => setShowAwardsModal(false)}
                teams={teams}
                allPlayers={players}
                tournamentName={auction?.fullTournamentName || auction?.title || settingsForm.fullTournamentName || settingsForm.title || 'Official Championship'}
                registrations={registrations}
                auctionLog={auction?.auctionLog || []}
                systemLogoUrl={systemBranding.logo}
            />
        </div>
    );
};

export default AuctionManage;