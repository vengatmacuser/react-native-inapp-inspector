import {StyleSheet} from 'react-native';
import {AppFonts} from './AppFonts';
import {AppColors} from './AppColors';

// Shared styles for the Inspector UI (repeated patterns + page-level layout).
// Built dynamically so dark-mode colors stay in sync with toggleGlobalTheme()
// (see rebuildCommonStyles wired into styles/index.ts).

const commonStyles: Record<string, any> = {};

const buildCommonStyles = (colors: any) => {
  const newStyles = StyleSheet.create({
    // ─── Layout ──────────────────────────────────────────────────────────────
    pageContainer: {
      flex: 1,
      backgroundColor: colors.grayBackground,
    },
    listHeader: {
      paddingHorizontal: 8,
      paddingTop: 10,
      paddingBottom: 6,
    },
    rowCenter: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    rowCenterWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
    },
    rowSpaceBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },

    // ─── Cards / rows ────────────────────────────────────────────────────────
    card: {
      backgroundColor: colors.primaryLight,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.grayBorderSecondary,
      shadowColor: colors.shadowColorString || '#64748B',
      shadowOffset: {width: 0, height: 4},
      shadowOpacity: 0.08,
      shadowRadius: 10,
      elevation: 3,
    },
    listCard: {
      marginHorizontal: 8,
      marginVertical: 5,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.grayBorderSecondary,
      backgroundColor: colors.primaryLight,
      padding: 10,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      shadowColor: colors.shadowColorString || '#64748B',
      shadowOffset: {width: 0, height: 3},
      shadowOpacity: 0.08,
      shadowRadius: 6,
      elevation: 2,
    },
    consoleRow: {
      marginHorizontal: 6,
      marginVertical: 3,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.grayBorderSecondary,
      backgroundColor: colors.primaryLight,
      padding: 8,
      flexDirection: 'row',
      gap: 6,
      alignItems: 'flex-start',
      shadowColor: colors.shadowColorString || '#64748B',
      shadowOffset: {width: 0, height: 2},
      shadowOpacity: 0.05,
      shadowRadius: 4,
      elevation: 1.5,
    },

    // ─── Search bar ──────────────────────────────────────────────────────────
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.primaryLight,
      borderRadius: 14,
      marginHorizontal: 8,
      marginTop: 10,
      marginBottom: 8,
      paddingHorizontal: 10,
      borderWidth: 1,
      borderColor: colors.grayBorderSecondary,
      height: 38,
      shadowColor: colors.shadowColorString || '#64748B',
      shadowOffset: {width: 0, height: 2},
      shadowOpacity: 0.06,
      shadowRadius: 5,
      elevation: 2,
    },

    // ─── Tabs / pills ────────────────────────────────────────────────────────
    tabBarStrip: {
      backgroundColor: colors.grayBackground,
      borderBottomWidth: 1.5,
      borderBottomColor: '#CBD5E1',
      paddingVertical: 6,
    },
    subTabPill: {
      paddingVertical: 6,
      paddingHorizontal: 14,
      borderRadius: 14,
      alignItems: 'center',
      flexDirection: 'row',
      gap: 6,
      backgroundColor: colors.primaryLight,
      borderWidth: 1,
      borderColor: '#CBD5E1',
      shadowColor: colors.black,
      shadowOffset: {width: 0, height: 2},
      shadowOpacity: 0.10,
      shadowRadius: 4,
      elevation: 2,
    },
    subTabPillActive: {
      backgroundColor: colors.purple,
      borderWidth: 1,
      borderColor: colors.purpleShade700,
      shadowColor: colors.purple,
      shadowOffset: {width: 0, height: 3},
      shadowOpacity: 0.28,
      shadowRadius: 6,
      elevation: 3,
    },
    subTabPillText: {
      fontFamily: AppFonts.interMedium,
      fontSize: 12,
      color: colors.grayTextStrong,
    },
    subTabPillTextActive: {
      fontFamily: AppFonts.interBold,
      fontSize: 12,
      color: colors.white,
    },
    innerTab: {
      paddingVertical: 8,
      paddingHorizontal: 4,
      borderBottomWidth: 2,
      borderBottomColor: 'transparent',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    countBadge: {
      minWidth: 20,
      height: 18,
      borderRadius: 9,
      paddingHorizontal: 5,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.grayBackground,
    },

    // ─── Header / address bar ────────────────────────────────────────────────
    addressBar: {
      paddingHorizontal: 12,
      paddingTop: 6,
      paddingBottom: 6,
      backgroundColor: colors.primaryLight,
      borderBottomWidth: 1,
      borderBottomColor: colors.dividerColor,
    },
    addressBarInner: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.primaryLight,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.grayBorderSecondary,
      paddingHorizontal: 10,
      paddingVertical: 6,
      gap: 8,
      shadowColor: colors.shadowColorString || '#64748B',
      shadowOffset: {width: 0, height: 1.5},
      shadowOpacity: 0.04,
      shadowRadius: 3,
      elevation: 1,
    },
    inspectBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.purpleShade50,
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderBottomWidth: 1,
      borderBottomColor: colors.dividerColor,
    },

    // ─── Badges / buttons ────────────────────────────────────────────────────
    badgeActive: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.greenStatus,
      borderWidth: 1,
      borderColor: '#A7F3D0',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
    },
    iconButton: {
      width: 28,
      height: 28,
      borderRadius: 14,
      backgroundColor: colors.primaryLight,
      borderWidth: 1,
      borderColor: '#CBD5E1',
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: colors.black,
      shadowOffset: {width: 0, height: 1.5},
      shadowOpacity: 0.10,
      shadowRadius: 3,
      elevation: 2,
    },
  });

  // Clear old keys and copy new ones (keeps the exported object identity).
  Object.keys(commonStyles).forEach(key => delete commonStyles[key]);
  Object.assign(commonStyles, newStyles);
};

// Initial build
buildCommonStyles(AppColors);

export const rebuildCommonStyles = (colors: any) => {
  buildCommonStyles(colors);
};

export default commonStyles;