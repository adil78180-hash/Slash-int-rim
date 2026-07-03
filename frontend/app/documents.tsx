import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect, Stack } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import {
  api,
  DOCUMENT_TYPE_ORDER,
  DocumentsSummary,
  DocumentType,
  UserDocument,
} from "@/src/api/client";
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";

const ICONS: Record<DocumentType, keyof typeof Ionicons.glyphMap> = {
  id_card: "card-outline",
  vital_card: "medkit-outline",
  address_proof: "home-outline",
  rib: "wallet-outline",
  cv: "document-text-outline",
};

const HELP_TEXTS: Record<DocumentType, string> = {
  id_card:
    "Carte nationale d'identité ou passeport en cours de validité (recto + verso si CNI).",
  vital_card:
    "Photo de la carte vitale ou attestation de droits Ameli (lisible).",
  address_proof:
    "Facture EDF / téléphone / loyer / assurance — moins de 3 mois.",
  rib: "Relevé d'identité bancaire à votre nom (IBAN + BIC visibles).",
  cv: "Votre CV à jour (PDF de préférence). Il sera transmis aux entreprises lors de vos candidatures.",
};

function statusVisual(s: UserDocument["status"]): {
  label: string;
  bg: string;
  fg: string;
  icon: keyof typeof Ionicons.glyphMap;
} {
  switch (s) {
    case "verified":
      return {
        label: "Vérifié",
        bg: "#DCFCE7",
        fg: "#15803D",
        icon: "checkmark-circle",
      };
    case "pending":
      return {
        label: "En cours de vérif.",
        bg: "#FEF3C7",
        fg: "#92400E",
        icon: "time-outline",
      };
    case "rejected":
      return {
        label: "Refusé",
        bg: "#FEE2E2",
        fg: "#B91C1C",
        icon: "close-circle",
      };
    default:
      return {
        label: "À fournir",
        bg: colors.surfaceTertiary,
        fg: colors.onSurfaceTertiary,
        icon: "cloud-upload-outline",
      };
  }
}

export default function DocumentsScreen() {
  const { user, refresh } = useAuth();
  const [summary, setSummary] = useState<DocumentsSummary | null>(
    user?.documents_summary || null
  );
  const [loading, setLoading] = useState(false);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    type: DocumentType;
    label: string;
    mime: string;
    data: string;
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api<DocumentsSummary>("/profile/documents");
      setSummary(data);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const askChoice = (type: DocumentType) => {
    if (Platform.OS === "web") {
      // Web: directly open document picker (covers files + images)
      pickFile(type);
      return;
    }
    Alert.alert(
      "Téléverser le document",
      "Choisis une source",
      [
        { text: "Prendre une photo", onPress: () => takePhoto(type) },
        { text: "Choisir dans la galerie", onPress: () => pickImage(type) },
        { text: "Fichier (PDF/image)", onPress: () => pickFile(type) },
        { text: "Annuler", style: "cancel" },
      ],
      { cancelable: true }
    );
  };

  const handleResultAsset = async (
    type: DocumentType,
    base64: string | undefined | null,
    mimeType: string,
    filename?: string | null
  ) => {
    if (!base64) {
      Alert.alert("Erreur", "Impossible de lire le fichier sélectionné.");
      return;
    }
    if (base64.length > 6 * 1024 * 1024) {
      Alert.alert("Trop volumineux", "Le fichier doit faire moins de 6 Mo.");
      return;
    }
    setUploadingKey(type);
    try {
      const data = await api<DocumentsSummary>(`/profile/documents/${type}`, {
        method: "POST",
        body: {
          data: base64,
          mime_type: mimeType,
          filename: filename || null,
        },
      });
      setSummary(data);
      await refresh();
    } catch (e: any) {
      Alert.alert("Erreur", e.message || "Téléversement échoué");
    } finally {
      setUploadingKey(null);
    }
  };

  const toBase64FromUri = async (uri: string): Promise<string | null> => {
    try {
      const r = await fetch(uri);
      const blob = await r.blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || "");
          const i = result.indexOf(",");
          resolve(i >= 0 ? result.slice(i + 1) : result);
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  };

  const takePhoto = async (type: DocumentType) => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        "Permission refusée",
        "Active la caméra dans les réglages pour scanner ton document."
      );
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      base64: true,
      quality: 0.7,
      mediaTypes: ["images"],
    });
    if (res.canceled) return;
    const a = res.assets?.[0];
    if (!a) return;
    let b64 = a.base64;
    if (!b64 && a.uri) b64 = (await toBase64FromUri(a.uri)) || undefined;
    await handleResultAsset(
      type,
      b64,
      a.mimeType || "image/jpeg",
      a.fileName
    );
  };

  const pickImage = async (type: DocumentType) => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        "Permission refusée",
        "Active l'accès à la galerie pour choisir une photo."
      );
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      base64: true,
      quality: 0.7,
      mediaTypes: ["images"],
    });
    if (res.canceled) return;
    const a = res.assets?.[0];
    if (!a) return;
    let b64 = a.base64;
    if (!b64 && a.uri) b64 = (await toBase64FromUri(a.uri)) || undefined;
    await handleResultAsset(
      type,
      b64,
      a.mimeType || "image/jpeg",
      a.fileName
    );
  };

  const pickFile = async (type: DocumentType) => {
    const res = await DocumentPicker.getDocumentAsync({
      type: ["application/pdf", "image/*"],
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (res.canceled) return;
    const a = res.assets?.[0];
    if (!a) return;
    const b64 = await toBase64FromUri(a.uri);
    if (!b64) {
      Alert.alert("Erreur", "Impossible de lire le fichier.");
      return;
    }
    await handleResultAsset(
      type,
      b64,
      a.mimeType || "application/octet-stream",
      a.name
    );
  };

  const openPreview = async (type: DocumentType, label: string) => {
    try {
      const f = await api<{ data: string; mime_type: string }>(
        `/profile/documents/${type}/file`
      );
      const mime = f.mime_type || "image/jpeg";
      // For PDFs on web, open in a new tab via blob URL (better viewer).
      if (Platform.OS === "web" && mime === "application/pdf") {
        try {
          const byteChars = atob(f.data);
          const bytes = new Uint8Array(byteChars.length);
          for (let i = 0; i < byteChars.length; i += 1) bytes[i] = byteChars.charCodeAt(i);
          const blob = new Blob([bytes], { type: "application/pdf" });
          const url = URL.createObjectURL(blob);
          window.open(url, "_blank");
          setTimeout(() => URL.revokeObjectURL(url), 60000);
          return;
        } catch {
          // fallback to modal below
        }
      }
      setPreview({ type, label, mime, data: f.data });
    } catch (e: any) {
      Alert.alert("Erreur", e.message || "Lecture impossible");
    }
  };

  const removeDoc = async (type: DocumentType, label: string) => {
    const go = async () => {
      try {
        const data = await api<DocumentsSummary>(
          `/profile/documents/${type}`,
          { method: "DELETE" }
        );
        setSummary(data);
        await refresh();
      } catch (e: any) {
        Alert.alert("Erreur", e.message || "Suppression échouée");
      }
    };
    if (Platform.OS === "web") {
      // eslint-disable-next-line no-alert
      if (confirm(`Supprimer ${label} ?`)) go();
    } else {
      Alert.alert("Supprimer ?", `${label} sera supprimé.`, [
        { text: "Annuler", style: "cancel" },
        { text: "Supprimer", style: "destructive", onPress: go },
      ]);
    }
  };

  const ordered: { type: DocumentType; doc: UserDocument }[] = (
    DOCUMENT_TYPE_ORDER as readonly DocumentType[]
  ).map((t) => ({
    type: t,
    doc:
      (summary && summary[t]) ||
      ({
        status: "missing",
        has_file: false,
        label: t,
      } as UserDocument),
  }));

  const done = ordered.filter((o) => o.doc.status === "verified").length;
  const pending = ordered.filter((o) => o.doc.status === "pending").length;
  const total = ordered.length;
  const pct = Math.round((done / total) * 100);

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <Stack.Screen options={{ headerShown: true, title: "Mes documents" }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.headerCard}>
          <View style={styles.headerRow}>
            <Ionicons name="shield-checkmark" size={26} color={colors.onBrandPrimary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle}>Vérification d'identité</Text>
              <Text style={styles.headerSub}>
                {done}/{total} vérifiés
                {pending > 0 ? ` · ${pending} en cours` : ""}
              </Text>
            </View>
            <Text style={styles.headerPct}>{pct}%</Text>
          </View>
          <View style={styles.bar}>
            <View style={[styles.barFill, { width: `${pct}%` }]} />
          </View>
        </View>

        {loading && !summary ? (
          <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: 24 }} />
        ) : (
          ordered.map(({ type, doc }) => {
            const v = statusVisual(doc.status);
            const isUploading = uploadingKey === type;
            return (
              <View
                key={type}
                style={styles.docCard}
                testID={`doc-card-${type}`}
              >
                <View style={styles.docTop}>
                  <View style={styles.docIcon}>
                    <Ionicons
                      name={ICONS[type]}
                      size={22}
                      color={colors.onBrandPrimary}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.docLabel}>{doc.label}</Text>
                    <Text style={styles.docHelp}>{HELP_TEXTS[type]}</Text>
                  </View>
                </View>

                <View style={styles.docMeta}>
                  <View style={[styles.statusPill, { backgroundColor: v.bg }]}>
                    <Ionicons name={v.icon} size={12} color={v.fg} />
                    <Text style={[styles.statusTxt, { color: v.fg }]}>{v.label}</Text>
                  </View>
                  {doc.uploaded_at && (
                    <Text style={styles.dateTxt}>
                      Téléversé {new Date(doc.uploaded_at).toLocaleDateString("fr-FR")}
                    </Text>
                  )}
                </View>

                {doc.status === "rejected" && doc.notes ? (
                  <View style={styles.rejectBox}>
                    <Ionicons name="alert-circle" size={14} color="#B91C1C" />
                    <Text style={styles.rejectTxt}>{doc.notes}</Text>
                  </View>
                ) : null}

                <View style={styles.actions}>
                  {doc.has_file ? (
                    <Pressable
                      testID={`doc-view-${type}`}
                      style={styles.btnGhost}
                      onPress={() => openPreview(type, doc.label)}
                    >
                      <Ionicons name="eye-outline" size={16} color={colors.brandPrimary} />
                      <Text style={styles.btnGhostTxt}>Voir</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    testID={`doc-upload-${type}`}
                    style={[styles.btnPrimary, isUploading && { opacity: 0.6 }]}
                    onPress={() => askChoice(type)}
                    disabled={isUploading}
                  >
                    {isUploading ? (
                      <ActivityIndicator color={colors.onBrandPrimary} />
                    ) : (
                      <>
                        <Ionicons
                          name={doc.has_file ? "refresh" : "cloud-upload"}
                          size={16}
                          color={colors.onBrandPrimary}
                        />
                        <Text style={styles.btnPrimaryTxt}>
                          {doc.has_file ? "Remplacer" : "Téléverser"}
                        </Text>
                      </>
                    )}
                  </Pressable>
                  {doc.has_file ? (
                    <Pressable
                      testID={`doc-delete-${type}`}
                      style={styles.btnDelete}
                      onPress={() => removeDoc(type, doc.label)}
                    >
                      <Ionicons name="trash-outline" size={16} color={colors.error} />
                    </Pressable>
                  ) : null}
                </View>
              </View>
            );
          })
        )}

        <View style={styles.legalBox}>
          <Ionicons name="lock-closed-outline" size={14} color={colors.muted} />
          <Text style={styles.legalTxt}>
            Tes documents sont chiffrés au repos et accessibles uniquement à l'équipe Slash Intérim
            pour la vérification de ton dossier.
          </Text>
        </View>
      </ScrollView>

      <Modal
        visible={!!preview}
        animationType="slide"
        onRequestClose={() => setPreview(null)}
        transparent
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setPreview(null)}
        >
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{preview?.label}</Text>
              <Pressable onPress={() => setPreview(null)} testID="close-preview">
                <Ionicons name="close" size={22} color={colors.onSurface} />
              </Pressable>
            </View>
            {preview ? (
              preview.mime.startsWith("image/") ? (
                <Image
                  source={{ uri: `data:${preview.mime};base64,${preview.data}` }}
                  style={styles.modalImage}
                  resizeMode="contain"
                />
              ) : (
                <View style={styles.modalPdf}>
                  <Ionicons name="document-text" size={64} color={colors.brandPrimary} />
                  <Text style={styles.modalPdfTxt}>
                    Fichier {preview.mime}{"\n"}(prévisualisation PDF disponible après vérif. admin)
                  </Text>
                </View>
              )
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, gap: spacing.md },

  headerCard: {
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  headerRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  headerTitle: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 16 },
  headerSub: { color: colors.onBrandPrimary, opacity: 0.85, fontSize: 12 },
  headerPct: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 22 },
  bar: { height: 6, backgroundColor: "rgba(0,0,0,0.18)", borderRadius: 3, overflow: "hidden" },
  barFill: { height: "100%", backgroundColor: colors.onBrandPrimary, borderRadius: 3 },

  docCard: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  docTop: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  docIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  docLabel: { color: colors.onSurface, fontWeight: "800", fontSize: 15 },
  docHelp: { color: colors.muted, fontSize: 12, marginTop: 1 },
  docMeta: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  statusTxt: { fontSize: 11, fontWeight: "700" },
  dateTxt: { color: colors.muted, fontSize: 11 },

  rejectBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#FEE2E2",
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radius.md,
  },
  rejectTxt: { color: "#B91C1C", fontSize: 12, flex: 1 },

  actions: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  btnGhost: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    borderRadius: radius.pill,
  },
  btnGhostTxt: { color: colors.brandPrimary, fontWeight: "700", fontSize: 13 },
  btnPrimary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
    flex: 1,
    justifyContent: "center",
    minHeight: 36,
  },
  btnPrimaryTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 13 },
  btnDelete: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#FEE2E2",
    alignItems: "center",
    justifyContent: "center",
  },

  legalBox: {
    flexDirection: "row",
    gap: 6,
    alignItems: "flex-start",
    backgroundColor: colors.surfaceTertiary,
    padding: spacing.sm,
    borderRadius: radius.md,
    marginTop: spacing.sm,
  },
  legalTxt: { color: colors.muted, fontSize: 11, flex: 1 },

  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.85)",
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    width: "100%",
    maxWidth: 480,
    overflow: "hidden",
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  modalTitle: { fontWeight: "800", fontSize: 16, color: colors.onSurface },
  modalImage: { width: "100%", height: 480, backgroundColor: "#000" },
  modalPdf: {
    width: "100%",
    height: 320,
    backgroundColor: colors.surfaceTertiary,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    padding: spacing.lg,
  },
  modalPdfTxt: { color: colors.muted, textAlign: "center", fontSize: 13 },
});
