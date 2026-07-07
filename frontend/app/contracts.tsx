import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import Constants from "expo-constants";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/api/client";
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";
import { formatDateRange, formatDateTime } from "@/src/utils/format";
import UploadContractModal from "@/src/components/UploadContractModal";

export type Contract = {
  id: string;
  number: string;
  type: "mission" | "mise_a_disposition";
  status: string;
  booking_id: string;
  mission_id: string;
  mission_title: string;
  candidate_id: string;
  candidate_name?: string;
  company_id: string;
  company_name?: string;
  start_date: string;
  end_date: string;
  hourly_rate: number;
  motif?: string;
  motif_label?: string;
  location: string;
  generated_at: string;
  candidate_signed_at?: string | null;
  company_signed_at?: string | null;
  updated_at: string;
  is_external?: boolean;
  has_external_pdf?: boolean;
  external_filename?: string | null;
};

const RAW_BACKEND =
  (Constants.expoConfig?.extra?.EXPO_PUBLIC_BACKEND_URL as string | undefined) ||
  process.env.EXPO_PUBLIC_BACKEND_URL ||
  "";
const BACKEND_URL = RAW_BACKEND.replace(/\/$/, "");

function statusLabel(c: Contract, userRole: string, userId: string): string {
  if (c.status === "signed") return "✅ Signé";
  if (c.status === "cancelled") return "❌ Annulé";
  if (c.type === "mission") {
    if (c.candidate_signed_at) return "✅ Signé par intérimaire";
    if (userRole === "candidate" && userId === c.candidate_id) return "⏳ À signer";
    return "⏳ En attente signature intérimaire";
  }
  if (c.company_signed_at) return "✅ Signé par entreprise";
  if (userRole === "company" && userId === c.company_id) return "⏳ À signer";
  return "⏳ En attente signature entreprise";
}

function needsSignature(c: Contract, userRole: string, userId: string): boolean {
  if (c.status === "signed" || c.status === "cancelled") return false;
  if (c.type === "mission" && userRole === "candidate" && userId === c.candidate_id) {
    return !c.candidate_signed_at;
  }
  if (c.type === "mise_a_disposition" && userRole === "company" && userId === c.company_id) {
    return !c.company_signed_at;
  }
  return false;
}

export default function ContractsPage() {
  const { user, token } = useAuth();
  const [items, setItems] = useState<Contract[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [signingId, setSigningId] = useState<string | null>(null);
  const [confirmSign, setConfirmSign] = useState<Contract | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const deleteContract = async (c: Contract) => {
    const doDelete = async () => {
      try {
        await api(`/contracts/${c.id}`, { method: "DELETE" });
        await load();
        showToast("Contrat supprimé");
      } catch (e: any) {
        Alert.alert("Erreur", e.message || "Suppression impossible");
      }
    };
    if (Platform.OS === "web") {
      if (confirm(`Supprimer ce contrat externe (${c.number}) ?`)) doDelete();
      return;
    }
    Alert.alert("Supprimer", `Supprimer ce contrat externe (${c.number}) ?`, [
      { text: "Annuler", style: "cancel" },
      { text: "Supprimer", style: "destructive", onPress: doDelete },
    ]);
  };

  const load = useCallback(async () => {
    try {
      const data = await api<Contract[]>("/contracts/me");
      setItems(data);
    } catch (e: any) {
      Alert.alert("Erreur", e.message || "Impossible de charger les contrats");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const doSign = async (c: Contract) => {
    setSigningId(c.id);
    try {
      await api(`/contracts/${c.id}/sign`, { method: "POST", body: { accept: true } });
      setConfirmSign(null);
      await load();
      if (Platform.OS !== "web") {
        Alert.alert("Contrat signé", "Votre signature a bien été enregistrée.");
      }
    } catch (e: any) {
      Alert.alert("Erreur", e.message || "Signature impossible");
    } finally {
      setSigningId(null);
    }
  };

  const openPDF = async (c: Contract) => {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      try {
        // External contracts with an uploaded PDF -> fetch as binary
        if (c.is_external && c.has_external_pdf) {
          const res = await fetch(
            `${BACKEND_URL || ""}/api/contracts/${c.id}/attachment`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (!res.ok) throw new Error("HTTP " + res.status);
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          window.open(url, "_blank");
          return;
        }
        const res = await fetch(
          `${BACKEND_URL || ""}/api/contracts/${c.id}/pdf`,
          { headers: { Authorization: `Bearer ${token}` } }
        );
        const html = await res.text();
        const blob = new Blob([html], { type: "text/html;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        window.open(url, "_blank");
      } catch (e: any) {
        Alert.alert("Erreur", e.message || "");
      }
      return;
    }
    // Mobile: naive open
    Alert.alert("Aperçu contrat", "Fonctionnalité optimisée pour le web pour l'instant.");
  };

  if (!user) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <Text style={styles.emptyTxt}>Vous devez être connecté pour voir vos contrats.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Contrats</Text>
        {(user.role === "candidate" || user.role === "company") ? (
          <Pressable
            onPress={() => setUploadOpen(true)}
            style={styles.headerAddBtn}
            testID="add-external-contract-btn"
          >
            <Ionicons name="add" size={18} color={colors.onBrandPrimary} />
          </Pressable>
        ) : (
          <View style={{ width: 32 }} />
        )}
      </View>

      {(user.role === "candidate" || user.role === "company") && (
        <Pressable
          onPress={() => setUploadOpen(true)}
          style={styles.uploadCta}
          testID="upload-contract-cta"
        >
          <Ionicons name="cloud-upload-outline" size={18} color={colors.brandPrimary} />
          <View style={{ flex: 1 }}>
            <Text style={styles.uploadCtaTitle}>
              Ajouter un contrat existant
            </Text>
            <Text style={styles.uploadCtaSub}>
              Uploadez le PDF d&apos;un contrat déjà signé depuis votre téléphone
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.muted} />
        </Pressable>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brandPrimary} size="large" />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(c) => c.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
              tintColor={colors.brandPrimary}
            />
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <Ionicons name="document-text-outline" size={48} color={colors.muted} />
              <Text style={styles.emptyTxt}>
                Aucun contrat pour le moment.{"\n"}
                Ils appara&icirc;tront ici d&egrave;s qu&apos;une mission est confirm&eacute;e.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const needs = needsSignature(item, user.role, user.id);
            const kindLabel =
              item.type === "mission" ? "Contrat de mission" : "Contrat de mise à disposition";
            return (
              <View style={styles.card} testID={`contract-${item.id}`}>
                <View style={styles.cardHeader}>
                  <View style={styles.numberRow}>
                    <Text style={styles.number}>{item.number}</Text>
                    {item.is_external ? (
                      <View style={styles.externalBadge}>
                        <Ionicons name="link-outline" size={11} color={colors.brandPrimary} />
                        <Text style={styles.externalBadgeTxt}>Externe</Text>
                      </View>
                    ) : null}
                  </View>
                  <View
                    style={[
                      styles.badge,
                      item.status === "signed" ? styles.badgeGreen : styles.badgeYellow,
                    ]}
                  >
                    <Text
                      style={[
                        styles.badgeTxt,
                        item.status === "signed" ? styles.badgeGreenTxt : styles.badgeYellowTxt,
                      ]}
                    >
                      {statusLabel(item, user.role, user.id)}
                    </Text>
                  </View>
                </View>
                <Text style={styles.kindTxt}>{kindLabel}</Text>
                <Text style={styles.missionTitle}>{item.mission_title}</Text>
                <Text style={styles.metaTxt}>
                  {item.location} · {formatDateRange(item.start_date, item.end_date)}
                </Text>
                <Text style={styles.metaTxt}>
                  {item.candidate_name} ↔ {item.company_name}
                </Text>
                {item.motif_label && (
                  <Text style={styles.motifTxt}>Motif : {item.motif_label}</Text>
                )}
                <Text style={styles.footerTxt}>Généré le {formatDateTime(item.generated_at)}</Text>

                <View style={styles.actions}>
                  <Pressable
                    testID={`contract-view-${item.id}`}
                    onPress={() => openPDF(item)}
                    style={[styles.btn, styles.btnSecondary]}
                  >
                    <Ionicons name="eye-outline" size={14} color={colors.onSurface} />
                    <Text style={styles.btnSecondaryTxt}>Voir / imprimer</Text>
                  </Pressable>
                  {needs && (
                    <Pressable
                      testID={`contract-sign-${item.id}`}
                      onPress={() => setConfirmSign(item)}
                      style={[styles.btn, styles.btnPrimary]}
                    >
                      <Ionicons name="checkmark-circle" size={14} color={colors.onBrandPrimary} />
                      <Text style={styles.btnPrimaryTxt}>Signer</Text>
                    </Pressable>
                  )}
                  {item.is_external && (
                    <Pressable
                      testID={`contract-delete-${item.id}`}
                      onPress={() => deleteContract(item)}
                      style={[styles.btn, styles.btnDanger]}
                    >
                      <Ionicons name="trash-outline" size={14} color={colors.error} />
                      <Text style={styles.btnDangerTxt}>Supprimer</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            );
          }}
        />
      )}

      <Modal
        visible={!!confirmSign}
        animationType="fade"
        transparent
        onRequestClose={() => setConfirmSign(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Signature du contrat</Text>
            <Text style={styles.modalHint}>
              En validant, vous confirmez avoir lu et accept&eacute; les termes du contrat{" "}
              <Text style={{ fontWeight: "800" }}>{confirmSign?.number}</Text>.{"\n\n"}
              Votre acceptation sera horodat&eacute;e et archiv&eacute;e avec votre adresse IP &agrave;
              titre de preuve, conform&eacute;ment &agrave; l&apos;article 1367 du Code civil.
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                testID="contract-sign-cancel"
                onPress={() => setConfirmSign(null)}
                style={[styles.btn, styles.btnSecondary, { flex: 1 }]}
              >
                <Text style={styles.btnSecondaryTxt}>Annuler</Text>
              </Pressable>
              <Pressable
                testID="contract-sign-confirm"
                onPress={() => confirmSign && doSign(confirmSign)}
                disabled={!!signingId}
                style={[styles.btn, styles.btnPrimary, { flex: 1 }, signingId && { opacity: 0.5 }]}
              >
                {signingId ? (
                  <ActivityIndicator color={colors.onBrandPrimary} size="small" />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle" size={16} color={colors.onBrandPrimary} />
                    <Text style={styles.btnPrimaryTxt}>J&apos;accepte et je signe</Text>
                  </>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <UploadContractModal
        visible={uploadOpen}
        role={user.role as "candidate" | "company"}
        onClose={() => setUploadOpen(false)}
        onCreated={() => {
          showToast("Contrat ajouté");
          load();
        }}
      />

      {toast && (
        <View style={styles.toast} testID="contracts-toast">
          <Text style={styles.toastTxt}>{toast}</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  iconBtn: { padding: spacing.xs },
  headerTitle: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: spacing.xl, gap: spacing.md },
  emptyTxt: { textAlign: "center", color: colors.onSurfaceTertiary, fontSize: 14, lineHeight: 20 },
  list: { padding: spacing.md, gap: spacing.md, paddingBottom: 100 },
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
    marginBottom: spacing.sm,
  },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  number: { fontWeight: "800", fontSize: 13, color: colors.brandPrimary },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill },
  badgeYellow: { backgroundColor: "#FEF3C7" },
  badgeGreen: { backgroundColor: "#DCFCE7" },
  badgeTxt: { fontSize: 10, fontWeight: "700" },
  badgeYellowTxt: { color: "#92400E" },
  badgeGreenTxt: { color: "#166534" },
  kindTxt: { fontSize: 11, color: colors.muted, marginTop: 4, fontWeight: "600", textTransform: "uppercase", letterSpacing: 0.5 },
  missionTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  metaTxt: { fontSize: 12, color: colors.onSurfaceTertiary },
  motifTxt: { fontSize: 11, color: colors.muted, marginTop: 4, fontStyle: "italic" },
  footerTxt: { fontSize: 10, color: colors.muted, marginTop: 6 },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  btn: {
    flexDirection: "row",
    gap: 4,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  btnPrimary: { backgroundColor: colors.brandPrimary },
  btnPrimaryTxt: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 12 },
  btnSecondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  btnSecondaryTxt: { color: colors.onSurface, fontWeight: "700", fontSize: 12 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.md,
  },
  modalCard: {
    width: "100%",
    maxWidth: 440,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  modalTitle: { fontSize: 17, fontWeight: "800", color: colors.onSurface, marginBottom: spacing.sm },
  modalHint: { fontSize: 13, color: colors.onSurfaceTertiary, lineHeight: 20, marginBottom: spacing.md },
  modalActions: { flexDirection: "row", gap: spacing.sm },
  headerAddBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  uploadCta: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandSecondary,
  },
  uploadCtaTitle: { color: colors.brandPrimary, fontWeight: "800", fontSize: 13 },
  uploadCtaSub: { color: colors.onSurfaceTertiary, fontSize: 11, marginTop: 2 },
  numberRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  externalBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.brandSecondary,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  externalBadgeTxt: { color: colors.brandPrimary, fontSize: 10, fontWeight: "800" },
  btnDanger: {
    backgroundColor: colors.error + "10",
    borderWidth: 1,
    borderColor: colors.error,
  },
  btnDangerTxt: { color: colors.error, fontWeight: "700", fontSize: 12 },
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
