import React, { useState, useEffect } from 'react';
import {
    Megaphone,
    Plus,
    Trash2,
    Copy,
    Eye,
    Image as ImageIcon,
    Check,
    X,
    Loader2,
} from 'lucide-react';
import {
    RegistrationConfig,
    RegistrationFormPopup,
    RegistrationFormSectionId,
} from '../types';
import { uploadImageOrFallback } from '../utils';
import { RegistrationPopupModal } from './RegistrationPopupModal';

export const REGISTRATION_SECTION_OPTIONS: Array<{
    id: RegistrationFormSectionId;
    label: string;
    description: string;
}> = [
    { id: 'landing', label: 'Entrance Screen', description: 'Welcome / Poster screen before form starts' },
    { id: 'details', label: 'Overview / Info', description: 'Step 1: Tournament briefing & overview' },
    { id: 'personal', label: 'Personal Details', description: 'Name, mobile, DOB, gender & photo' },
    { id: 'role', label: 'Playing Role', description: 'Batting, bowling or all-rounder selection' },
    { id: 'custom', label: 'Custom Fields', description: 'Additional custom form questions' },
    { id: 'jersey', label: 'Jersey Details', description: 'Name, number, size & kit preview' },
    { id: 'payment', label: 'Payment / Fee', description: 'UPI QR upload or Razorpay checkout' },
    { id: 'rules', label: 'Rules & Terms', description: 'Organizer contact, rules & declaration' },
    { id: 'success', label: 'Success Screen', description: 'Confirmation card after registration' },
];

export function getEffectiveRegistrationPopups(config?: RegistrationConfig | null): RegistrationFormPopup[] {
    if (!config) return [];
    if (Array.isArray(config.formPopups)) {
        return config.formPopups;
    }
    if (config.welcomePopup?.isEnabled || (config.welcomePopup?.message && config.welcomePopup.message.trim().length > 0)) {
        return [
            {
                id: 'legacy_welcome_popup',
                isEnabled: Boolean(config.welcomePopup?.isEnabled),
                title: "Organizer's Message",
                message: config.welcomePopup?.message || '',
                buttonText: 'Continue',
                autoCloseTimer: Number(config.welcomePopup?.autoCloseTimer) || 0,
                sections: ['details'],
                displayFrequency: 'ONCE_PER_PAGE',
            },
        ];
    }
    return [];
}

interface RegistrationPopupsEditorProps {
    auctionId?: string;
    regConfig: RegistrationConfig;
    setRegConfig: (next: RegistrationConfig) => void;
}

export const RegistrationPopupsEditor: React.FC<RegistrationPopupsEditorProps> = ({
    auctionId,
    regConfig,
    setRegConfig,
}) => {
    const [quickAddSection, setQuickAddSection] = useState<RegistrationFormSectionId>('personal');
    const [uploadingPopupId, setUploadingPopupId] = useState<string | null>(null);
    const [previewPopup, setPreviewPopup] = useState<RegistrationFormPopup | null>(null);

    const popups: RegistrationFormPopup[] = getEffectiveRegistrationPopups(regConfig);

    // Keep legacy welcomePopup harmlessly synced if only 1 legacy-like popup exists, or preserve clean formPopups array
    const commitPopups = (nextPopups: RegistrationFormPopup[]) => {
        setRegConfig({
            ...regConfig,
            formPopups: nextPopups,
        });
    };

    useEffect(() => {
        // If previewing and user closed via Escape inside modal, handled by onClose
    }, []);

    const createPopupForSections = (sections: RegistrationFormSectionId[]) => {
        const newPopup: RegistrationFormPopup = {
            id: `popup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            isEnabled: true,
            title: 'Important Notice',
            message: '',
            buttonText: 'Continue',
            autoCloseTimer: 0,
            sections: sections.length > 0 ? sections : ['personal'],
            displayFrequency: 'ONCE_PER_PAGE',
        };
        commitPopups([...popups, newPopup]);
    };

    const updatePopup = (popupId: string, patch: Partial<RegistrationFormPopup>) => {
        commitPopups(
            popups.map((p) => (p.id === popupId ? { ...p, ...patch } : p))
        );
    };

    const toggleSectionOnPopup = (popupId: string, sectionId: RegistrationFormSectionId) => {
        const target = popups.find((p) => p.id === popupId);
        if (!target) return;
        const current = target.sections || [];
        const nextSections = current.includes(sectionId)
            ? current.filter((s) => s !== sectionId)
            : [...current, sectionId];
        updatePopup(popupId, { sections: nextSections });
    };

    const duplicatePopup = (popup: RegistrationFormPopup) => {
        const cloned: RegistrationFormPopup = {
            ...popup,
            id: `popup_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            title: `${popup.title || 'Popup'} (Copy)`,
            sections: [...(popup.sections || [])],
        };
        commitPopups([...popups, cloned]);
    };

    const removePopup = (popupId: string) => {
        commitPopups(popups.filter((p) => p.id !== popupId));
    };

    const handlePopupImageUpload = async (popupId: string, file?: File) => {
        if (!file) return;
        setUploadingPopupId(popupId);
        try {
            // Immediate local preview for zero-delay visual feedback
            const previewUrl = URL.createObjectURL(file);
            updatePopup(popupId, { imageUrl: previewUrl });

            const url = await uploadImageOrFallback(
                file,
                auctionId || 'general',
                `reg_popup_${popupId}`,
                'REG_BANNER'
            );
            if (url) {
                updatePopup(popupId, { imageUrl: url });
            }
        } catch (err) {
            console.error('Failed to upload popup image:', err);
        } finally {
            setUploadingPopupId(null);
        }
    };

    return (
        <div className="bg-white p-6 rounded-[1.5rem] border border-gray-200 shadow-sm space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h3 className="text-[11px] font-black text-amber-600 uppercase tracking-[0.22em] flex items-center gap-2">
                        <Megaphone className="w-4 h-4" />
                        Form Popups & Section Notices
                    </h3>
                    <p className="text-xs text-gray-500 mt-1">
                        Add popups for any form section, or assign the same popup to multiple pages at once.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => createPopupForSections([quickAddSection])}
                    className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-black rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-2 whitespace-nowrap shrink-0 shadow-sm active:scale-95"
                >
                    <Plus className="w-4 h-4" /> Add Popup
                </button>
            </div>

            {/* Quick Section Target Toolbar */}
            <div className="p-3.5 bg-gray-50 rounded-xl border border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-xs font-semibold text-gray-600">
                    Starting section for new popup
                </span>
                <div className="flex items-center gap-2">
                    <select
                        value={quickAddSection}
                        onChange={(e) => setQuickAddSection(e.target.value as RegistrationFormSectionId)}
                        className="bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs font-semibold text-gray-700 outline-none focus:border-amber-500"
                    >
                        {REGISTRATION_SECTION_OPTIONS.map((sec) => (
                            <option key={sec.id} value={sec.id}>
                                {sec.label}
                            </option>
                        ))}
                    </select>
                    <button
                        type="button"
                        onClick={() => createPopupForSections([quickAddSection])}
                        className="px-3.5 py-2 bg-white hover:bg-amber-50 text-amber-700 border border-amber-200 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0"
                    >
                        Add Here
                    </button>
                </div>
            </div>

            {popups.length === 0 ? (
                <div className="py-8 px-4 text-center border border-dashed border-gray-200 rounded-xl bg-gray-50/50 space-y-3">
                    <p className="text-sm font-semibold text-gray-700">No form popups configured</p>
                    <p className="text-xs text-gray-500 max-w-md mx-auto">
                        Create a popup to show instructions, payment reminders, or posters on any registration page—including across multiple pages simultaneously.
                    </p>
                    <button
                        type="button"
                        onClick={() => createPopupForSections(['details', 'payment'])}
                        className="px-4 py-2 bg-white hover:bg-amber-50 text-amber-700 border border-amber-200 rounded-lg text-xs font-bold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                        <Plus className="w-3.5 h-3.5" /> Create First Popup
                    </button>
                </div>
            ) : (
                <div className="divide-y divide-gray-200 border border-gray-200 rounded-xl overflow-hidden">
                    {popups.map((popup, idx) => {
                        const selectedSections = popup.sections || [];
                        const activeNames = REGISTRATION_SECTION_OPTIONS
                            .filter((s) => selectedSections.includes(s.id))
                            .map((s) => s.label);

                        return (
                            <div key={popup.id} className="p-5 bg-white space-y-5">
                                {/* Top Header Row */}
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0 flex-1">
                                        <span className="text-xs font-bold text-gray-400 tabular-nums shrink-0">
                                            0{idx + 1}.
                                        </span>
                                        <input
                                            type="text"
                                            value={popup.title}
                                            onChange={(e) => updatePopup(popup.id, { title: e.target.value })}
                                            placeholder="Popup Title (e.g. Fee & Document Notice)"
                                            className="flex-1 min-w-[160px] bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-xs font-bold text-gray-800 outline-none focus:border-amber-500"
                                        />
                                    </div>

                                    <div className="flex items-center gap-2 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => setPreviewPopup(popup)}
                                            className="px-3 py-1.5 border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                                        >
                                            <Eye className="w-3.5 h-3.5" /> Preview
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => duplicatePopup(popup)}
                                            title="Duplicate popup"
                                            className="p-2 border border-gray-200 hover:bg-gray-50 text-gray-600 rounded-lg transition-colors"
                                        >
                                            <Copy className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => removePopup(popup.id)}
                                            title="Delete popup"
                                            className="p-2 border border-gray-200 hover:bg-red-50 hover:border-red-200 text-red-500 rounded-lg transition-colors"
                                        >
                                            <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                        <label className="relative inline-flex items-center cursor-pointer ml-1">
                                            <input
                                                type="checkbox"
                                                className="sr-only peer"
                                                checked={popup.isEnabled}
                                                onChange={(e) => updatePopup(popup.id, { isEnabled: e.target.checked })}
                                            />
                                            <div className="w-10 h-5 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-500" />
                                        </label>
                                    </div>
                                </div>

                                {/* Message & Optional Poster */}
                                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                                    <div className="lg:col-span-2 space-y-2">
                                        <label className="block text-xs font-semibold text-gray-600">
                                            Popup Message
                                        </label>
                                        <textarea
                                            className="w-full border border-gray-200 rounded-xl p-3 text-xs font-medium text-gray-700 h-28 focus:border-amber-500 outline-none bg-gray-50/60"
                                            placeholder="Write the message players will see when they open these sections..."
                                            value={popup.message}
                                            onChange={(e) => updatePopup(popup.id, { message: e.target.value })}
                                        />
                                    </div>

                                    <div className="space-y-2">
                                        <div className="flex items-center justify-between">
                                            <label className="text-xs font-semibold text-gray-600">
                                                Optional Image
                                            </label>
                                            {popup.imageUrl && (
                                                <button
                                                    type="button"
                                                    onClick={() => updatePopup(popup.id, { imageUrl: '' })}
                                                    className="text-xs font-semibold text-red-500 hover:text-red-600 inline-flex items-center gap-1"
                                                >
                                                    <X className="w-3 h-3" /> Remove
                                                </button>
                                            )}
                                        </div>
                                        <label className="h-28 border border-dashed border-gray-300 hover:border-amber-400 rounded-xl bg-gray-50 flex flex-col items-center justify-center cursor-pointer overflow-hidden relative transition-colors">
                                            {uploadingPopupId === popup.id ? (
                                                <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
                                            ) : popup.imageUrl ? (
                                                <img
                                                    src={popup.imageUrl}
                                                    alt={popup.title || 'Popup attachment'}
                                                    referrerPolicy="no-referrer"
                                                    className="w-full h-full object-contain p-1"
                                                />
                                            ) : (
                                                <div className="text-center px-3">
                                                    <ImageIcon className="w-5 h-5 text-gray-300 mx-auto mb-1" />
                                                    <span className="text-[11px] font-medium text-gray-500 block">
                                                        Upload image
                                                    </span>
                                                </div>
                                            )}
                                            <input
                                                type="file"
                                                className="hidden"
                                                accept="image/*"
                                                onChange={(e) => {
                                                    const f = e.target.files?.[0];
                                                    if (f) handlePopupImageUpload(popup.id, f);
                                                    e.target.value = '';
                                                }}
                                            />
                                        </label>
                                    </div>
                                </div>

                                {/* Timing & Button Controls */}
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-600 mb-1">
                                            Button Label
                                        </label>
                                        <input
                                            type="text"
                                            value={popup.buttonText ?? 'Continue'}
                                            onChange={(e) => updatePopup(popup.id, { buttonText: e.target.value })}
                                            placeholder="Continue"
                                            className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-xs font-semibold text-gray-700 outline-none focus:border-amber-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-600 mb-1">
                                            Auto-Close (Sec, 0 = Manual)
                                        </label>
                                        <input
                                            type="number"
                                            min={0}
                                            max={120}
                                            value={popup.autoCloseTimer ?? 0}
                                            onChange={(e) =>
                                                updatePopup(popup.id, {
                                                    autoCloseTimer: Math.max(0, parseInt(e.target.value, 10) || 0),
                                                })
                                            }
                                            className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-xs font-semibold text-gray-700 tabular-nums outline-none focus:border-amber-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-gray-600 mb-1">
                                            Multi-Page Trigger Rule
                                        </label>
                                        <select
                                            value={popup.displayFrequency || 'ONCE_PER_PAGE'}
                                            onChange={(e) =>
                                                updatePopup(popup.id, {
                                                    displayFrequency: e.target.value as RegistrationFormPopup['displayFrequency'],
                                                })
                                            }
                                            className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-xs font-semibold text-gray-700 outline-none focus:border-amber-500"
                                        >
                                            <option value="ONCE_PER_PAGE">Show on each selected page</option>
                                            <option value="EVERY_VISIT">Show every time page opens</option>
                                            <option value="ONCE_PER_SESSION">Show once per form visit</option>
                                        </select>
                                    </div>
                                </div>

                                {/* Multi-Page / Section Selector */}
                                <div className="space-y-2.5 pt-2 border-t border-gray-100">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="text-xs font-semibold text-gray-700">
                                            Show on Form Pages / Sections (Select one or multiple)
                                        </span>
                                        <div className="flex items-center gap-3 text-xs font-semibold">
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    updatePopup(popup.id, {
                                                        sections: REGISTRATION_SECTION_OPTIONS.map((s) => s.id),
                                                    })
                                                }
                                                className="text-amber-600 hover:text-amber-700 whitespace-nowrap"
                                            >
                                                Select All Pages
                                            </button>
                                            <span className="text-gray-300" aria-hidden="true">/</span>
                                            <button
                                                type="button"
                                                onClick={() => updatePopup(popup.id, { sections: [] })}
                                                className="text-gray-500 hover:text-gray-700 whitespace-nowrap"
                                            >
                                                Clear
                                            </button>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                        {REGISTRATION_SECTION_OPTIONS.map((section) => {
                                            const isSelected = selectedSections.includes(section.id);
                                            return (
                                                <button
                                                    key={section.id}
                                                    type="button"
                                                    onClick={() => toggleSectionOnPopup(popup.id, section.id)}
                                                    title={section.description}
                                                    className={`px-3 py-2 rounded-lg border text-left text-xs font-semibold transition-colors flex items-center gap-2 ${
                                                        isSelected
                                                            ? 'bg-amber-50 border-amber-400 text-amber-900'
                                                            : 'bg-gray-50 border-gray-200 text-gray-600 hover:border-gray-300'
                                                    }`}
                                                >
                                                    <span
                                                        className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                                            isSelected
                                                                ? 'bg-amber-500 border-amber-500 text-black'
                                                                : 'bg-white border-gray-300'
                                                        }`}
                                                    >
                                                        {isSelected && <Check className="w-3 h-3" />}
                                                    </span>
                                                    <span className="truncate">{section.label}</span>
                                                </button>
                                            );
                                        })}
                                    </div>

                                    <p className="text-xs text-gray-500">
                                        {activeNames.length > 0 ? (
                                            <>
                                                Active on {activeNames.length}{' '}
                                                {activeNames.length === 1 ? 'page' : 'pages'}:{' '}
                                                {activeNames.join(' · ')}
                                            </>
                                        ) : (
                                            'No pages selected yet — select one or more sections above to display this popup.'
                                        )}
                                    </p>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            <RegistrationPopupModal
                popup={previewPopup}
                theme={regConfig.theme}
                sectionLabel={
                    previewPopup?.sections?.length
                        ? REGISTRATION_SECTION_OPTIONS.filter((s) =>
                              previewPopup.sections.includes(s.id)
                          )
                              .map((s) => s.label)
                              .join(' · ')
                        : 'Preview'
                }
                onClose={() => setPreviewPopup(null)}
            />
        </div>
    );
};
