import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";
import { formatDateRange } from "@/src/utils/format";
import { DateTimeField } from "@/src/components/DateTimeField";

type Availability = {
  id: string;
  candidate_id: string;
  start_date: string;
  end_date: string;
  kind: "available" | "unavailable" | string;
  note?: string | null;
  created_at: string;
};

export default function CandidateAvailabilitiesPage() {
  const [items, setItems] = useState<Availability[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [kind, setKind] = useState<"available" | "unavailable">("available");
  const [start, setStart] = useState<Date | null>(null);
  const [end, setEnd] = useState<Date | null>(null);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const load = useCallback(async () => {
    try {
      const res = await api<Availability[]>("/availabilities/me");
      setItems(res);
    } catch (e: any) {
      showToast(e.message || "Erreur de chargement");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const submit = async () => {
    setError(null);
    if (!start || !end) return setError("Dates requises");
    if (end < start) return setError("La fin doit être après le début");
    setSubmitting(true);
    try {
      await api("/availabilities", {
        method: "POST",
        body: {
          start_date: start.toISOString(),
          end_date: end.toISOString(),
          kind,
          note: note.trim() || null,
        },
      });
      setModalOpen(false);
      setStart(null);
      setEnd(null);
      setNote("");
      await load();
      showToast("Créneau ajouté");
    } catch (e: any) {
      setError(e.message || "Erreur");
    } finally {
      setSubmitting(false);
    }
  };

  const deleteItem = async (a: Availability) => {
    const doDelete = async () => {
      try {
        await api(`/availabilities/${a.id}`, { method: "DELETE" });
        await load();
        showToast("Créneau supprimé");
      } catch (e: any) {
        showToast(e.message || "Erreur");
      }
    };
    if (Platform.OS === "web") {
      if (confirm("Supprimer ce créneau ?")) doDelete();
      return;
    }
    Alert.alert("Supprimer", "Supprimer ce créneau ?", [
      { text: "Annuler", style: "cancel" },
      { text: "Supprimer", style: "destructive", onPress: doDelete },
    ]);
  };

  const openNew = (k: "available" | "unavailable") => {
    setKind(k);
    setError(null);
    setStart(null);
    setEnd(null);
    setNote("");
    setModalOpen(true);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Mes disponibilités</Text>
          <Text style={styles.subtitle}>{items.length} créneau(x)</Text>
        </View>
      </View>

      <View style={styles.quickActions}>
        <Pressable
          onPress={() => openNew("available")}
          style={[styles.quickBtn, styles.availBtn]}
          testID="new-available-btn"
        >
          <Ionicons name="checkmark-circle" size={16} color={colors.success} />
          <Text style={styles.availBtnTxt}>Je suis disponible</Text>
        </Pressable>
        <Pressable
          onPress={() => openNew("unavailable")}
          style={[styles.quickBtn, styles.unavailBtn]}
          testID="new-unavailable-btn"
        >
          <Ionicons name="close-circle" size={16} color={colors.error} />
          <Text style={styles.unavailBtnTxt}>Je suis indisponible</Text>
        </Pressable>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xl }} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(a) => a.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="calendar-outline" size={40} color={colors.muted} />
              <Text style={styles.emptyTxt}>Aucune disponibilité déclarée</Text>
              <Text style={styles.emptySub}>
                Indiquez à l&apos;agence les périodes où vous êtes libre ou occupé
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isAvail = item.kind === "available";
            return (
              <View
                style={[
                  styles.card,
                  { borderLeftColor: isAvail ? colors.success : colors.error },
                ]}
                testID={`availability-${item.id}`}
              >
                <View style={styles.cardTop}>
                  <View style={styles.cardKindRow}>
                    <Ionicons
                      name={isAvail ? "checkmark-circle" : "close-circle"}
                      size={18}
                      color={isAvail ? colors.success : colors.error}
                    />
                    <Text style={styles.cardKind}>
                      {isAvail ? "Disponible" : "Indisponible"}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => deleteItem(item)}
                    hitSlop={8}
                    testID={`delete-availability-${item.id}`}
                  >
                    <Ionicons name="trash-outline" size={16} color={colors.muted} />
                  </Pressable>
                </View>
                <Text style={styles.dateRange}>
                  {formatDateRange(item.start_date, item.end_date)}
                </Text>
                {item.note ? <Text style={styles.noteTxt}>{item.note}</Text> : null}
              </View>
            );
          }}
        />
      )}

      <Modal
        transparent
        animationType="slide"
        visible={modalOpen}
        onRequestClose={() => setModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {kind === "available" ? "Nouvelle disponibilité" : "Nouvelle indisponibilité"}
              </Text>
              <Pressable onPress={() => setModalOpen(false)} disabled={submitting}>
                <Ionicons name="close" size={22} color={colors.onSurface} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ paddingBottom: spacing.md }}>
              <View style={styles.kindToggle}>
                {(["available", "unavailable"] as const).map((k) => (
                  <Pressable
                    key={k}
                    onPress={() => setKind(k)}
                    style={[
                      styles.kindToggleBtn,
                      kind === k && (k === "available" ? styles.kindActiveAvail : styles.kindActiveUnavail),
                    ]}
                  >
                    <Text
                      style={[
                        styles.kindToggleTxt,
                        kind === k && styles.kindToggleTxtActive,
                      ]}
                    >
                      {k === "available" ? "Disponible" : "Indisponible"}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.label}>Début</Text>
              <DateTimeField value={start} onChange={setStart} placeholder="Date et heure de début" />

              <Text style={styles.label}>Fin</Text>
              <DateTimeField value={end} onChange={setEnd} placeholder="Date et heure de fin" />

              <Text style={styles.label}>Note (optionnel)</Text>
              <TextInput
                value={note}
                onChangeText={setNote}
                placeholder="Ex. congés annuels, formation…"
                placeholderTextColor={colors.muted}
                style={[styles.input, styles.textArea]}
                multiline
              />

              {error && <Text style={styles.error}>{error}</Text>}

              <View style={styles.modalActions}>
                <Pressable
                  onPress={() => setModalOpen(false)}
                  style={[styles.btn, styles.btnSecondary]}
                  disabled={submitting}
                >
                  <Text style={styles.btnSecondaryTxt}>Annuler</Text>
                </Pressable>
                <Pressable
                  onPress={submit}
                  style={[styles.btn, styles.btnPrimary, submitting && { opacity: 0.6 }]}
                  disabled={submitting}
                  testID="submit-availability-btn"
                >
                  {submitting ? (
                    <ActivityIndicator color={colors.onBrandPrimary} />
                  ) : (
                    <Text style={styles.btnPrimaryTxt}>Enregistrer</Text>
                  )}
                </Pressable>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {toast && (
        <View style={styles.toast}>
          <Text style={styles.toastTxt}>{toast}</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  header: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  backBtn: { padding: 6, borderRadius: radius.md },
  title: { fontSize: 22, fontWeight: "700", color: colors.onSurface },
  subtitle: { fontSize: 12, color: colors.muted, marginTop: 2 },
  quickActions: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  quickBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  availBtn: { borderColor: colors.success, backgroundColor: colors.success + "10" },
  availBtnTxt: { color: colors.success, fontWeight: "700", fontSize: 13 },
  unavailBtn: { borderColor: colors.error, backgroundColor: colors.error + "10" },
  unavailBtnTxt: { color: colors.error, fontWeight: "700", fontSize: 13 },
  list: { padding: spacing.lg, gap: spacing.md, paddingBottom: 120 },
  empty: { alignItems: "center", padding: spacing.xxl, gap: spacing.xs },
  emptyTxt: { color: colors.onSurface, fontSize: 15, fontWeight: "700", marginTop: spacing.sm },
  emptySub: { color: colors.muted, fontSize: 12, textAlign: "center" },
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 4,
    gap: 4,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardKindRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  cardKind: { color: colors.onSurface, fontWeight: "800", fontSize: 14 },
  dateRange: { color: colors.onSurface, fontSize: 14, marginTop: 2 },
  noteTxt: { color: colors.muted, fontSize: 12, marginTop: 4, fontStyle: "italic" },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  modalCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
    maxHeight: "85%",
  },
  modalHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  modalTitle: { fontSize: 18, fontWeight: "800", color: colors.onSurface },
  kindToggle: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: 4,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
  },
  kindToggleBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.md,
    alignItems: "center",
  },
  kindActiveAvail: { backgroundColor: colors.success },
  kindActiveUnavail: { backgroundColor: colors.error },
  kindToggleTxt: { color: colors.onSurfaceTertiary, fontWeight: "700", fontSize: 13 },
  kindToggleTxtActive: { color: "#fff" },
  label: { color: colors.onSurfaceTertiary, fontSize: 12, marginTop: spacing.md, marginBottom: 6, fontWeight: "700" },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.sm,
    color: colors.onSurface,
  },
  textArea: { minHeight: 60, textAlignVertical: "top" },
  error: {
    marginTop: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.error + "10",
    color: colors.error,
    fontSize: 12,
    fontWeight: "700",
  },
  modalActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.lg },
  btn: { flex: 1, paddingVertical: 12, borderRadius: radius.md, alignItems: "center" },
  btnSecondary: { backgroundColor: colors.surfaceTertiary },
  btnSecondaryTxt: { color: colors.onSurface, fontWeight: "700" },
  btnPrimary: { backgroundColor: colors.brandPrimary },
  btnPrimaryTxt: { color: colors.onBrandPrimary, fontWeight: "800" },
  toast: {
    position: "absolute",
    bottom: 30,
    left: spacing.lg,
    right: spacing.lg,
    backgroundColor: colors.surfaceInverse,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: "center",
  },
  toastTxt: { color: colors.onSurfaceInverse, fontWeight: "600" },
});
