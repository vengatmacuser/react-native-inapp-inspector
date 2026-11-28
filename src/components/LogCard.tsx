import {Method} from '../types';
import React, {useEffect, useRef, useMemo} from 'react';
import {
  Alert,
  Animated,
  Linking,
  View,
  Pressable,
  Text,
  StyleSheet,
} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import {AppColors} from '../styles/AppColors';
import {METHOD_COLORS} from '../constants';
import {
  getStatusColor,
  getDurationColor,
  formatDateTime,
  getSize,
  getPath,
  getBaseUrl,
  openWithPostman,
} from '../helpers';
import {
  CalendarIcon,
  ClockIcon,
  SizeIcon,
  CircleCheckIcon,
  CircleAlertIcon,
  CircleXIcon,
  RepeatIcon,
  ForwardChevronIcon,
  GlobeIcon,
  PostmanIcon,
} from './NetworkIcons';
import {AppFonts} from '../styles/AppFonts';
import {LogCardProps} from '../types';
import HighlightText from './HighlightText';
import TouchableScale from './TouchableScale';
import {useTranslation} from '../i18n';

function LogCard({
  item,
  onPress,
  timelineMinStart,
  timelineTotalRange,
  isNew,
  isSelected,
  onToggleSelect,
  searchStr,
  testID,
}: LogCardProps) {
  const {t} = useTranslation();
  const methodColor = METHOD_COLORS[item.method as Method] ?? METHOD_COLORS.ALL;

  const urlParsed = useMemo(() => {
    try {
      const u = new URL(item.url);
      const host = u.host;
      const path = u.pathname + (u.search ? u.search : '');
      const isHttps = u.protocol === 'https:';
      return {host, path: path || '/', isHttps};
    } catch {
      const isHttps = item.url.toLowerCase().startsWith('https:');
      const path = getPath(item.url);
      const host = getBaseUrl(item.url).replace(/^https?:\/\//, '');
      return {host, path: path || item.url, isHttps};
    }
  }, [item.url]);

  const handleOpenUrl = (e?: any) => {
    e?.stopPropagation?.();
    Alert.alert(
      t('common.openInBrowser') || 'Open URL',
      `${t('common.openInBrowserPrompt') || 'Choose how you want to open or inspect this URL:'}\n\n${item.url}`,
      [
        {text: t('common.cancel') || 'Cancel', style: 'cancel'},
        {
          text: 'Open in Postman',
          onPress: () => openWithPostman(item),
        },
        {
          text: t('common.open') || 'Browser',
          onPress: () => {
            Linking.openURL(item.url).catch(() => {
              Alert.alert(t('common.error') || 'Error', t('common.cannotOpenUrl') || 'Could not open URL');
            });
          },
        },
      ],
    );
  };

  const handleOpenPostman = (e?: any) => {
    e?.stopPropagation?.();
    openWithPostman(item);
  };

  const isFailed =
    item.status === 0 || (item.status != null && item.status >= 400);
  const isLoading = item.status == null;
  const statusColor = getStatusColor(item.status);
  const durationColor = getDurationColor(item.duration);

  const cardStatusColor = isLoading
    ? AppColors.darkOrange
    : isFailed
    ? AppColors.errorColor
    : AppColors.greenColor;

  const shimmerOpacity = useRef(new Animated.Value(isNew ? 0.35 : 0)).current;
  useEffect(() => {
    if (isNew) {
      Animated.timing(shimmerOpacity, {
        toValue: 0,
        duration: 1200,
        useNativeDriver: true,
      }).start();
    }
  }, [isNew, shimmerOpacity]);

  const getStatusText = () => {
    if (isLoading) return '...';
    if (item.status === 0 || item.status == null) {
      return t('network.statusFailed') || 'FAILED';
    }
    const num = typeof item.status === 'number' ? item.status : parseInt(String(item.status || 0), 10);
    if (num === 200) return '200 OK';
    if (num === 201) return '201 Created';
    if (num === 204) return '204 No Content';
    if (num === 304) return '304 Not Modified';
    if (num === 400) return '400 Bad Req';
    if (num === 401) return '401 Unauth';
    if (num === 403) return '403 Forbidden';
    if (num === 404) return '404 Not Found';
    if (num === 500) return '500 Error';
    return String(item.status);
  };

  const renderStatusIcon = () => {
    if (isLoading) {
      return <ClockIcon color={AppColors.darkOrange} size={10} />;
    }
    const num = typeof item.status === 'number' ? item.status : parseInt(String(item.status || 0), 10);
    if (num >= 200 && num < 300) {
      return <CircleCheckIcon color={AppColors.greenColor} size={10} />;
    }
    if (num >= 300 && num < 400) {
      return <RepeatIcon color={AppColors.amber700} size={10} />;
    }
    if (num >= 400 && num < 500) {
      return <CircleAlertIcon color={AppColors.darkOrange} size={10} />;
    }
    return <CircleXIcon color={AppColors.errorColor} size={10} />;
  };

  const triggeredAt = formatDateTime(item.startTime);
  const isJson = item.url.split('?')[0].toLowerCase().endsWith('.json');

  const handleCardPress = React.useCallback(() => {
    onPress?.(item);
  }, [onPress, item]);

  return (
    <View style={styles.container}>
      <TouchableScale
        testID={testID}
        onPress={handleCardPress}
        style={[
          styles.card,
          {
            borderLeftWidth: 3.5,
            borderLeftColor: cardStatusColor,
            backgroundColor: isFailed ? AppColors.errorCardBg : AppColors.white,
          },
        ]}>
        <View style={styles.cardBody}>
          {/* Row 1: Header (Checkbox, Serial, Method Badge, Client Tag, Status Pill) */}
          <View style={styles.cardHeaderRow}>
            <View style={styles.cardHeaderLeft}>
              <Pressable
                onPress={() => onToggleSelect(item.id)}
                hitSlop={12}
                style={[
                  styles.smallCheckbox,
                  isSelected && styles.smallCheckboxChecked,
                ]}>
                {isSelected && (
                  <Svg width={9} height={9} viewBox="0 0 24 24" fill="none">
                    <Path
                      d="M20 6L9 17l-5-5"
                      stroke={AppColors.white}
                      strokeWidth="4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </Svg>
                )}
              </Pressable>

              <Text style={styles.serialNumber}>#{item.id + 1}</Text>

              <View
                style={[styles.methodBadge, {backgroundColor: methodColor}]}>
                <Text style={styles.methodBadgeText}>
                  {item.method}
                </Text>
              </View>

              {item.client && (
                <View
                  style={[
                    styles.chip,
                    {
                      backgroundColor:
                        item.client === 'axios'
                          ? `${AppColors.purple}14`
                          : item.client === 'apollo' || item.client === 'graphql'
                          ? `${AppColors.pink500}14`
                          : item.client === 'xhr'
                          ? `${AppColors.amber500}14`
                          : `${AppColors.sky500}14`,
                      borderColor:
                        item.client === 'axios'
                          ? `${AppColors.purple}30`
                          : item.client === 'apollo' || item.client === 'graphql'
                          ? `${AppColors.pink500}30`
                          : item.client === 'xhr'
                          ? `${AppColors.amber500}30`
                          : `${AppColors.sky500}30`,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.chipText,
                      {
                        color:
                          item.client === 'axios'
                            ? AppColors.purple
                            : item.client === 'apollo' || item.client === 'graphql'
                            ? AppColors.pink500
                            : item.client === 'xhr'
                            ? AppColors.amber700
                            : AppColors.sky600,
                      },
                    ]}>
                    {item.client.toUpperCase()}
                  </Text>
                </View>
              )}

              {/* GraphQL Indicator */}
              {(item.url.toLowerCase().includes('graphql') ||
                item.client === 'apollo' ||
                item.client === 'graphql') && (
                <View
                  style={[
                    styles.chip,
                    {
                      backgroundColor: AppColors.roseBg,
                      borderColor: AppColors.roseBorder,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.chipText,
                      {color: AppColors.pink600},
                    ]}>
                    GQL
                  </Text>
                </View>
              )}
            </View>

            <View style={styles.cardHeaderRight}>
              <View
                style={[
                  styles.statusPill,
                  {
                    backgroundColor: isFailed
                      ? `${AppColors.errorColor}14`
                      : isLoading
                      ? `${AppColors.darkOrange}14`
                      : `${statusColor}14`,
                    borderColor: isFailed
                      ? `${AppColors.errorColor}33`
                      : isLoading
                      ? `${AppColors.darkOrange}33`
                      : `${statusColor}33`,
                  },
                ]}>
                {renderStatusIcon()}
                <Text
                  style={[
                    styles.statusPillText,
                    {
                      color: isFailed
                        ? AppColors.errorColor
                        : isLoading
                        ? AppColors.darkOrange
                        : statusColor,
                    },
                  ]}>
                  {getStatusText()}
                </Text>
              </View>
              <Pressable
                onPress={handleOpenUrl}
                hitSlop={{top: 6, bottom: 6, left: 3, right: 3}}
                style={styles.globeBtn}
                accessibilityRole="button"
                accessibilityLabel="Open in Browser">
                <GlobeIcon color={AppColors.grayTextWeak} size={12} />
              </Pressable>
              <Pressable
                onPress={handleOpenPostman}
                hitSlop={{top: 6, bottom: 6, left: 3, right: 3}}
                style={[
                  styles.globeBtn,
                  {
                    backgroundColor: 'rgba(255, 108, 55, 0.12)',
                    borderColor: 'rgba(255, 108, 55, 0.28)',
                  },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Open with Postman">
                <PostmanIcon color="#FF6C37" size={11} />
              </Pressable>
              <View style={styles.chevronWrapper}>
                <ForwardChevronIcon color={AppColors.grayTextWeak} size={13} />
              </View>
            </View>
          </View>

          {/* Row 2: Clean Smart URL Container (URL Host first, then Slug/Path further below) */}
          <View style={styles.urlBox}>
            {/* Top Sub-Row: Protocol + Host URL + Badges */}
            <View style={styles.urlMainRow}>
              <View style={styles.hostRow}>
                <View
                  style={[
                    styles.protoBadge,
                    {
                      backgroundColor: urlParsed.isHttps
                        ? `${AppColors.emerald600}12`
                        : `${AppColors.amber600}12`,
                      borderColor: urlParsed.isHttps
                        ? `${AppColors.emerald600}2B`
                        : `${AppColors.amber600}2B`,
                    },
                  ]}>
                  <Text
                    style={[
                      styles.protoBadgeText,
                      {
                        color: urlParsed.isHttps
                          ? AppColors.emerald600
                          : AppColors.amber700,
                      },
                    ]}>
                    {urlParsed.isHttps ? 'HTTPS' : 'HTTP'}
                  </Text>
                </View>
                <HighlightText
                  text={urlParsed.host || item.url}
                  search={searchStr}
                  style={styles.hostText}
                  highlightStyle={styles.highlight}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                />
              </View>
              <View style={styles.urlBadgeRow}>
                {isJson && (
                  <View style={styles.jsonBadge}>
                    <Text style={styles.jsonBadgeText}>.json</Text>
                  </View>
                )}
                {item.duplicateCount != null && item.duplicateCount > 1 && (
                  <View style={styles.dupBadge}>
                    <Text style={styles.dupBadgeText}>×{item.duplicateCount}</Text>
                  </View>
                )}
              </View>
            </View>

            {/* Bottom Sub-Row: Slug / Path */}
            <View style={styles.slugRow}>
              <HighlightText
                text={urlParsed.path}
                search={searchStr}
                style={styles.pathText}
                highlightStyle={styles.highlight}
                numberOfLines={1}
                ellipsizeMode="middle"
              />
            </View>
          </View>

          {/* Row 3: Footer (Timestamp on Left, Response Size & Duration on Right) */}
          <View style={styles.cardFooterRow}>
            <View style={styles.footerLeft}>
              <View style={styles.cardDateRow}>
                <CalendarIcon color={AppColors.grayTextWeak} size={10} />
                <Text style={styles.cardDateText} numberOfLines={1}>{triggeredAt}</Text>
              </View>
            </View>

            <View style={styles.footerRight}>
              {item.response != null && (
                <View style={styles.metaStatChip}>
                  <SizeIcon color={AppColors.purple} size={9} />
                  <Text style={styles.metaStatText}>
                    {getSize(item.response)}
                  </Text>
                </View>
              )}

              {item.duration != null && !isFailed && (
                <View
                  style={[
                    styles.metaStatChip,
                    {
                      backgroundColor: `${durationColor}12`,
                      borderColor: `${durationColor}2E`,
                    },
                  ]}>
                  <ClockIcon color={durationColor} size={9} />
                  <Text style={[styles.metaStatText, {color: durationColor}]}>
                    {item.duration}ms
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* Mini Latency Timing Waterfall Bar (Always fixed height) */}
          <View style={styles.waterfallContainer}>
            {typeof item.duration === 'number' && item.duration > 0 && !isFailed && (
              <View
                style={[
                  styles.waterfallBar,
                  {
                    width: `${Math.min(100, Math.max(6, (item.duration / 1200) * 100))}%`,
                    backgroundColor: durationColor,
                  },
                ]}
              />
            )}
          </View>
        </View>

        {isNew && (
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {backgroundColor: methodColor, opacity: shimmerOpacity},
            ]}
          />
        )}
      </TouchableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    height: 126,
    justifyContent: 'center',
  },
  card: {
    height: 118,
    alignSelf: 'stretch',
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: AppColors.grayBorderSecondary,
    shadowColor: AppColors.shadowColorString,
    shadowOffset: {width: 0, height: 3},
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  cardBody: {
    height: '100%',
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 6,
    justifyContent: 'space-between',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 22,
    minHeight: 22,
    maxHeight: 22,
  },
  cardHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 4,
    gap: 4.5,
    minWidth: 0,
    overflow: 'hidden',
  },
  cardHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 0,
  },
  smallCheckbox: {
    width: 15,
    height: 15,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: AppColors.grayTextWeak,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppColors.white,
  },
  smallCheckboxChecked: {
    backgroundColor: AppColors.purple,
    borderColor: AppColors.purple,
  },
  serialNumber: {
    fontFamily: AppFonts.interBold,
    fontWeight: '700',
    color: AppColors.grayTextWeak,
    fontSize: 10,
    lineHeight: 13,
    fontVariant: ['tabular-nums'],
    letterSpacing: 0.1,
  },
  methodBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodBadgeText: {
    fontFamily: AppFonts.interBold,
    fontWeight: '700',
    fontSize: 9.5,
    lineHeight: 12,
    letterSpacing: 0.4,
    color: AppColors.white,
  },
  chip: {
    paddingHorizontal: 5.5,
    paddingVertical: 1.5,
    borderRadius: 4,
    borderWidth: 1,
  },
  chipText: {
    fontFamily: AppFonts.interBold,
    fontWeight: '700',
    fontSize: 9,
    lineHeight: 12,
    letterSpacing: 0.3,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3.5,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
    flexShrink: 0,
  },
  statusPillText: {
    fontFamily: AppFonts.interBold,
    fontWeight: '700',
    fontSize: 9.5,
    lineHeight: 12,
    letterSpacing: 0.2,
    fontVariant: ['tabular-nums'],
  },
  globeBtn: {
    width: 26,
    height: 22,
    borderRadius: 5,
    backgroundColor: `${AppColors.grayTextWeak}14`,
    borderWidth: 1,
    borderColor: `${AppColors.grayTextWeak}28`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevronWrapper: {
    paddingLeft: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  urlBox: {
    backgroundColor: AppColors.grayBackground,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: AppColors.dividerColor,
    paddingHorizontal: 7,
    paddingVertical: 4.5,
    height: 48,
    minHeight: 48,
    maxHeight: 48,
    justifyContent: 'center',
    gap: 2.5,
    overflow: 'hidden',
  },
  urlMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    minHeight: 16,
  },
  hostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
    minWidth: 0,
  },
  protoBadge: {
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 3.5,
    borderWidth: 1,
  },
  protoBadgeText: {
    fontFamily: AppFonts.interBold,
    fontWeight: '700',
    fontSize: 8,
    lineHeight: 10,
    letterSpacing: 0.3,
  },
  hostText: {
    fontFamily: AppFonts.interBold,
    fontWeight: '600',
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: -0.2,
    color: AppColors.primaryBlack,
    flex: 1,
  },
  urlBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  jsonBadge: {
    backgroundColor: `${AppColors.darkOrange}14`,
    borderColor: `${AppColors.darkOrange}2E`,
    borderWidth: 1,
    paddingHorizontal: 4.5,
    paddingVertical: 1,
    borderRadius: 3.5,
  },
  jsonBadgeText: {
    fontFamily: AppFonts.interBold,
    fontSize: 8.5,
    color: AppColors.darkOrange,
  },
  dupBadge: {
    backgroundColor: `${AppColors.purple}14`,
    borderColor: `${AppColors.purple}2E`,
    borderWidth: 1,
    paddingHorizontal: 4.5,
    paddingVertical: 1,
    borderRadius: 3.5,
  },
  dupBadgeText: {
    fontFamily: AppFonts.interBold,
    fontSize: 8.5,
    color: AppColors.purple,
  },
  slugRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 15,
  },
  pathText: {
    fontFamily: AppFonts.interMedium,
    fontWeight: '500',
    fontSize: 11,
    lineHeight: 14.5,
    letterSpacing: -0.1,
    color: AppColors.slate600 || AppColors.grayText,
    flex: 1,
  },
  highlight: {
    backgroundColor: AppColors.yellowHighlight,
    color: AppColors.primaryBlack,
    borderRadius: 2,
  },
  cardFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 18,
    minHeight: 18,
    maxHeight: 18,
    gap: 4,
  },
  footerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4.5,
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
  },
  footerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  cardDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3.5,
  },
  cardDateText: {
    fontFamily: AppFonts.interRegular,
    fontSize: 10,
    lineHeight: 13,
    fontVariant: ['tabular-nums'],
    color: AppColors.slate400,
  },

  metaStatChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: AppColors.violetSoftBg,
    borderColor: AppColors.violetSoftBorder,
    borderWidth: 1,
    paddingHorizontal: 5.5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  metaStatText: {
    fontFamily: AppFonts.interBold,
    fontWeight: '600',
    color: AppColors.violetSoftText,
    fontSize: 9.5,
    lineHeight: 12,
    fontVariant: ['tabular-nums'],
  },
  waterfallContainer: {
    height: 2.5,
    width: '100%',
    backgroundColor: AppColors.graySurface,
    borderRadius: 1.5,
    overflow: 'hidden',
    marginTop: 2,
  },
  waterfallBar: {
    height: '100%',
    borderRadius: 1.5,
  },
});

function areLogCardPropsEqual(prev: LogCardProps, next: LogCardProps): boolean {
  return (
    prev.item === next.item &&
    prev.isSelected === next.isSelected &&
    prev.isNew === next.isNew &&
    prev.searchStr === next.searchStr &&
    prev.onPress === next.onPress &&
    prev.onToggleSelect === next.onToggleSelect
  );
}

export default React.memo(LogCard, areLogCardPropsEqual);
