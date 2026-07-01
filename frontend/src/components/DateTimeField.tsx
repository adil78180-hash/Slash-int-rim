import { useMemo, useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "@/src/theme";

type Props = {
  value: Date | null;
  onChange: (d: Date) => void;
  label?: string;
  placeholder?: string;
  minDate?: Date;
  testID?: string;
};

const MONTHS_FR = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
];

const WEEKDAYS_SHORT = ["L", "M", "M", "J", "V", "S", "D"];
const WEEKDAYS_LONG = [
  "Dimanche",
  "Lundi",
  "Mardi",
  "Mercredi",
  "Jeudi",
  "Vendredi",
  "Samedi",
];

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = [0, 15, 30, 45];

const pad = (n: number) => n.toString().padStart(2, "0");

function formatDisplay(d: Date): string {
  const weekday = WEEKDAYS_LONG[d.getDay()];
  const day = d.getDate();
  const month = MONTHS_FR[d.getMonth()].toLowerCase();
  return `${weekday} ${day} ${month} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isSameDay(a: Date, b: Date) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function startOfDay(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function buildMonthGrid(year: number, month: number): (Date | null)[] {
  const first = new Date(year, month, 1);
  // 0=Sunday..6=Saturday. Convert to Monday-first (0=Mon..6=Sun)
  const dayOfWeek = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < dayOfWeek; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function DateTimeField({
  value,
  onChange,
  label,
  placeholder = "Sélectionner…",
  minDate,
  testID,
}: Props) {
  const [open, setOpen] = useState(false);
  const initial = value || (minDate ? new Date(minDate.getTime()) : new Date());

  const [viewMonth, setViewMonth] = useState<{ y: number; m: number }>({
    y: initial.getFullYear(),
    m: initial.getMonth(),
  });
  const [pickedDate, setPickedDate] = useState<Date>(initial);
  const [hour, setHour] = useState<number>(initial.getHours());
  const [minute, setMinute] = useState<number>(
    MINUTES.includes(initial.getMinutes())
      ? initial.getMinutes()
      : MINUTES.reduce((prev, curr) =>
          Math.abs(curr - initial.getMinutes()) < Math.abs(prev - initial.getMinutes())
            ? curr
            : prev
        )
  );

  const grid = useMemo(() => buildMonthGrid(viewMonth.y, viewMonth.m), [viewMonth]);
  const minDay = minDate ? startOfDay(minDate) : null;

  const openModal = () => {
    const base = value || initial;
    setPickedDate(base);
    setViewMonth({ y: base.getFullYear(), m: base.getMonth() });
    setHour(base.getHours());
    const mm = base.getMinutes();
    setMinute(
      MINUTES.includes(mm)
        ? mm
        : MINUTES.reduce((prev, curr) =>
            Math.abs(curr - mm) < Math.abs(prev - mm) ? curr : prev
          )
    );
    setOpen(true);
  };

  const confirm = () => {
    const d = new Date(pickedDate);
    d.setHours(hour, minute, 0, 0);
    onChange(d);
    setOpen(false);
  };

  const goPrevMonth = () => {
    setViewMonth((v) => {
      const m = v.m - 1;
      return m < 0 ? { y: v.y - 1, m: 11 } : { y: v.y, m };
    });
  };
  const goNextMonth = () => {
    setViewMonth((v) => {
      const m = v.m + 1;
      return m > 11 ? { y: v.y + 1, m: 0 } : { y: v.y, m };
    });
  };

  const displayText = value ? formatDisplay(value) : placeholder;

  return (
    <View>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <Pressable
        testID={testID}
        onPress={openModal}
        style={[styles.field, !value && { borderStyle: "dashed" }]}
      >
        <Ionicons name="calendar-outline" size={18} color={colors.brandPrimary} />
        <Text style={[styles.fieldTxt, !value && { color: colors.muted }]} numberOfLines={1}>
          {displayText}
        </Text>
        <Ionicons name="chevron-down" size={16} color={colors.muted} />
      </Pressable>

      <Modal
        visible={open}
        animationType="fade"
        transparent
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.headerRow}>
              <Text style={styles.headerTitle}>{label || "Sélectionner date & heure"}</Text>
              <Pressable
                testID="dtf-close"
                onPress={() => setOpen(false)}
                style={styles.closeBtn}
              >
                <Ionicons name="close" size={20} color={colors.onSurface} />
              </Pressable>
            </View>

            {/* Month navigation */}
            <View style={styles.monthRow}>
              <Pressable onPress={goPrevMonth} style={styles.monthNav} testID="dtf-prev-month">
                <Ionicons name="chevron-back" size={18} color={colors.onSurface} />
              </Pressable>
              <Text style={styles.monthTitle}>
                {MONTHS_FR[viewMonth.m]} {viewMonth.y}
              </Text>
              <Pressable onPress={goNextMonth} style={styles.monthNav} testID="dtf-next-month">
                <Ionicons name="chevron-forward" size={18} color={colors.onSurface} />
              </Pressable>
            </View>

            <View style={styles.weekRow}>
              {WEEKDAYS_SHORT.map((w, i) => (
                <Text key={i} style={styles.weekLabel}>
                  {w}
                </Text>
              ))}
            </View>

            <View style={styles.grid}>
              {grid.map((cell, i) => {
                if (!cell) return <View key={i} style={styles.cell} />;
                const disabled = minDay ? startOfDay(cell) < minDay : false;
                const selected = isSameDay(cell, pickedDate);
                const isToday = isSameDay(cell, new Date());
                return (
                  <Pressable
                    key={i}
                    disabled={disabled}
                    onPress={() => setPickedDate(cell)}
                    style={[
                      styles.cell,
                      styles.dayCell,
                      selected && styles.dayCellSelected,
                      isToday && !selected && styles.dayCellToday,
                      disabled && { opacity: 0.3 },
                    ]}
                    testID={`dtf-day-${cell.getFullYear()}-${cell.getMonth() + 1}-${cell.getDate()}`}
                  >
                    <Text
                      style={[
                        styles.dayTxt,
                        selected && styles.dayTxtSelected,
                        isToday && !selected && styles.dayTxtToday,
                      ]}
                    >
                      {cell.getDate()}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Time selection */}
            <Text style={styles.sectionLabel}>Heure</Text>
            <View style={styles.timeRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.timeLabel}>Heure</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.pickerContent}
                >
                  {HOURS.map((h) => {
                    const selected = h === hour;
                    return (
                      <Pressable
                        key={h}
                        onPress={() => setHour(h)}
                        style={[styles.pill, selected && styles.pillSelected]}
                        testID={`dtf-hour-${h}`}
                      >
                        <Text style={[styles.pillTxt, selected && styles.pillTxtSelected]}>
                          {pad(h)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            </View>

            <View style={styles.timeRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.timeLabel}>Minutes</Text>
                <View style={styles.minuteRow}>
                  {MINUTES.map((m) => {
                    const selected = m === minute;
                    return (
                      <Pressable
                        key={m}
                        onPress={() => setMinute(m)}
                        style={[styles.minutePill, selected && styles.pillSelected]}
                        testID={`dtf-minute-${m}`}
                      >
                        <Text style={[styles.pillTxt, selected && styles.pillTxtSelected]}>
                          {pad(m)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>

            <View style={styles.previewRow}>
              <Ionicons name="time-outline" size={16} color={colors.onSurfaceTertiary} />
              <Text style={styles.previewTxt}>
                {formatDisplay(
                  (() => {
                    const d = new Date(pickedDate);
                    d.setHours(hour, minute, 0, 0);
                    return d;
                  })()
                )}
              </Text>
            </View>

            <View style={styles.actions}>
              <Pressable
                onPress={() => setOpen(false)}
                style={[styles.actionBtn, styles.cancelBtn]}
                testID="dtf-cancel"
              >
                <Text style={styles.cancelBtnTxt}>Annuler</Text>
              </Pressable>
              <Pressable
                onPress={confirm}
                style={[styles.actionBtn, styles.confirmBtn]}
                testID="dtf-confirm"
              >
                <Text style={styles.confirmBtnTxt}>Valider</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13, color: colors.onSurfaceTertiary, marginTop: spacing.md, marginBottom: 6 },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    backgroundColor: colors.surfaceSecondary,
  },
  fieldTxt: { flex: 1, fontSize: 15, color: colors.onSurface, fontWeight: "600" },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.md,
  },
  sheet: {
    width: "100%",
    maxWidth: 380,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    ...Platform.select({
      ios: { shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 20, shadowOffset: { width: 0, height: 6 } },
      android: { elevation: 8 },
      web: { boxShadow: "0 6px 24px rgba(0,0,0,0.2)" } as any,
      default: {},
    }),
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.md,
  },
  headerTitle: { fontSize: 16, fontWeight: "700", color: colors.onSurface },
  closeBtn: { padding: spacing.xs },
  monthRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  monthNav: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceTertiary,
  },
  monthTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  weekRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  weekLabel: {
    flex: 1,
    textAlign: "center",
    fontSize: 11,
    fontWeight: "700",
    color: colors.onSurfaceTertiary,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  cell: {
    width: `${100 / 7}%`,
    aspectRatio: 1,
    padding: 2,
  },
  dayCell: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.sm,
  },
  dayCellSelected: { backgroundColor: colors.brandPrimary },
  dayCellToday: { borderWidth: 1, borderColor: colors.brandPrimary },
  dayTxt: { fontSize: 13, color: colors.onSurface, fontWeight: "600" },
  dayTxtSelected: { color: colors.onBrandPrimary, fontWeight: "800" },
  dayTxtToday: { color: colors.brandPrimary },
  sectionLabel: {
    fontSize: 12,
    color: colors.onSurfaceTertiary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginTop: spacing.md,
    marginBottom: 6,
  },
  timeRow: { flexDirection: "row", gap: spacing.sm, marginTop: 4 },
  timeLabel: { fontSize: 11, color: colors.muted, marginBottom: 4 },
  pickerContent: { gap: 6, paddingRight: spacing.md },
  pill: {
    minWidth: 44,
    height: 34,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
    backgroundColor: colors.surface,
  },
  pillSelected: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  pillTxt: { fontSize: 13, color: colors.onSurface, fontWeight: "700" },
  pillTxtSelected: { color: colors.onBrandPrimary },
  minuteRow: { flexDirection: "row", gap: 6 },
  minutePill: {
    flex: 1,
    height: 40,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  previewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.sm,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: radius.md,
  },
  previewTxt: { flex: 1, fontSize: 13, color: colors.onSurface, fontWeight: "600" },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  actionBtn: { flex: 1, paddingVertical: 12, borderRadius: radius.md, alignItems: "center" },
  cancelBtn: { backgroundColor: colors.surfaceTertiary },
  cancelBtnTxt: { color: colors.onSurface, fontWeight: "700", fontSize: 14 },
  confirmBtn: { backgroundColor: colors.brandPrimary },
  confirmBtnTxt: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 14 },
});

export default DateTimeField;
