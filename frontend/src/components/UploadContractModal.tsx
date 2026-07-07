import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";
import { DateTimeField } from "@/src/components/DateTimeField";

type Props = {
  visible: boolean;
  role: "candidate" | "company";
  onClose: () => void;
  onCreated: () => void;
};

async function fileToBase64(uri: string): Promise<string | null> {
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
}

export default function UploadContractModal({ visible, role, onClose, onCreated }: Props) {
  const [missionTitle, setMissionTitle] = useState("");
  const [otherPartyName, setOtherPartyName] = useState("");
  const [location, setLocation] = useState("");
  const [start, setStart] = useState<Date | null>(null);
  const [end, setEnd] = useState<Date | null>(null);
  const [hourlyRate, setHourlyRate] = useState("");
  const [notes, setNotes] = useState("");
  const [pdfB64, setPdfB64] = useState<string | null>(null);
  const [pdfFilename, setPdfFilename] = useState<string | null>(null);
  const [pdfSize, setPdfSize] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setMissionTitle("");
    setOtherPartyName("");
    setLocation("");
    setStart(null);
    setEnd(null);
    setHourlyRate("");
    setNotes("");
    setPdfB64(null);
    setPdfFilename(null);
    setPdfSize(0);
    setError(null);
    setSubmitting(false);
  }, [visible]);

  const pickPdf = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf"],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (res.canceled) return;
      const a = res.assets?.[0];
      if (!a) return;
      if (a.size && a.size > 8 * 1024 * 1024) {
        setError("PDF trop volumineux (max 8 Mo)");
        return;
      }
      const b64 = await fileToBase64(a.uri);
      if (!b64) {
        setError("Impossible de lire le PDF");
        return;
      }
      setPdfB64(b64);
      setPdfFilename(a.name || "contrat.pdf");
      setPdfSize(a.size || 0);
      setError(null);
    } catch (e: any) {
      setError(e?.message || "Erreur");
    }
  };

  const submit = async () => {
    setError(null);
    if (!missionTitle.trim()) return setError("Intitulé de mission requis");
    if (!location.trim()) return setError("Lieu requis");
    if (!start || !end) return setError("Dates de début et fin requises");
    if (end <= start) return setError("La fin doit être après le début");
    const rate = parseFloat(hourlyRate.replace(",", "."));
    if (!isFinite(rate) || rate <= 0) return setError("Taux horaire invalide");
    if (!otherPartyName.trim()) {
      return setError(
        role === "candidate"
          ? "Nom de l'entreprise requis"
          : "Nom de l'intérimaire requis"
      );
    }
    if (!pdfB64) return setError("Veuillez joindre le PDF du contrat");

    setSubmitting(true);
    try {
      const body: any = {
        type: role === "candidate" ? "mission" : "mise_a_disposition",
        mission_title: missionTitle.trim(),
        location: location.trim(),
        start_date: start.toISOString(),
        end_date: end.toISOString(),
        hourly_rate: rate,
        notes: notes.trim() || null,
        external_pdf_base64: pdfB64,
        external_filename: pdfFilename,
      };
      if (role === "candidate") {
        body.company_name = otherPartyName.trim();
      } else {
        body.candidate_name = otherPartyName.trim();
      }
      await api("/contracts/upload", { method: "POST", body });
      onCreated();
      onClose();
    } catch (e: any) {
      setError(e?.message || "Erreur lors de l'ajout");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Ajouter un contrat existant</Text>
              <Text style={styles.subtitle}>
                {role === "candidate"
                  ? "Uploadez le PDF de votre contrat de mission signé"
                  : "Uploadez le PDF de votre contrat de mise à disposition signé"}
              </Text>
            </View>
            <Pressable onPress={onClose} disabled={submitting} testID="close-upload-modal">
              <Ionicons name="close" size={22} color={colors.onSurface} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={{ paddingBottom: spacing.lg }}>
            <Text style={styles.label}>Intitulé de la mission</Text>
            <TextInput
              value={missionTitle}
              onChangeText={setMissionTitle}
              placeholder="Ex. Cariste manutentionnaire"
              placeholderTextColor={colors.muted}
              style={styles.input}
              testID="upload-mission-title"
            />

            <Text style={styles.label}>
              {role === "candidate" ? "Entreprise" : "Intérimaire"}
            </Text>
            <TextInput
              value={otherPartyName}
              onChangeText={setOtherPartyName}
              placeholder={
                role === "candidate"
                  ? "Nom / raison sociale de l'entreprise"
                  : "Nom et prénom de l'intérimaire"
              }
              placeholderTextColor={colors.muted}
              style={styles.input}
              testID="upload-other-party"
            />

            <Text style={styles.label}>Lieu</Text>
            <TextInput
              value={location}
              onChangeText={setLocation}
              placeholder="Ex. 75015 Paris"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <Text style={styles.label}>Début</Text>
            <DateTimeField value={start} onChange={setStart} placeholder="Date et heure de début" />
            <Text style={styles.label}>Fin</Text>
            <DateTimeField value={end} onChange={setEnd} placeholder="Date et heure de fin" />

            <Text style={styles.label}>Taux horaire (€/h)</Text>
            <TextInput
              value={hourlyRate}
              onChangeText={setHourlyRate}
              placeholder="Ex. 22.50"
              keyboardType="decimal-pad"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <Text style={styles.label}>Notes (optionnel)</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Commentaires internes"
              placeholderTextColor={colors.muted}
              style={[styles.input, styles.textArea]}
              multiline
            />

            <Text style={styles.label}>PDF du contrat signé (obligatoire, max 8 Mo)</Text>
            <Pressable onPress={pickPdf} style={styles.uploadBtn} testID="upload-pick-pdf">
              <Ionicons name="cloud-upload-outline" size={20} color={colors.brandPrimary} />
              <Text style={styles.uploadTxt}>
                {pdfFilename
                  ? `${pdfFilename} (${Math.round(pdfSize / 1024)} Ko)`
                  : "Choisir un fichier PDF depuis votre téléphone"}
              </Text>
              {pdfFilename && (
                <Pressable
                  onPress={() => {
                    setPdfB64(null);
                    setPdfFilename(null);
                    setPdfSize(0);
                  }}
                  hitSlop={8}
                >
                  <Ionicons name="close-circle" size={18} color={colors.muted} />
                </Pressable>
              )}
            </Pressable>

            {error && <Text style={styles.error}>{error}</Text>}

            <View style={styles.actions}>
              <Pressable
                onPress={onClose}
                style={[styles.btn, styles.btnSecondary]}
                disabled={submitting}
              >
                <Text style={styles.btnSecondaryTxt}>Annuler</Text>
              </Pressable>
              <Pressable
                onPress={submit}
                style={[styles.btn, styles.btnPrimary, submitting && { opacity: 0.6 }]}
                disabled={submitting}
                testID="submit-upload-contract"
              >
                {submitting ? (
                  <ActivityIndicator color={colors.onBrandPrimary} />
                ) : (
                  <Text style={styles.btnPrimaryTxt}>Ajouter le contrat</Text>
                )}
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  card: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    maxHeight: "92%",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: Platform.OS === "web" ? spacing.lg : spacing.xxl,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  title: { fontSize: 18, fontWeight: "800", color: colors.onSurface },
  subtitle: { fontSize: 12, color: colors.muted, marginTop: 2 },
  label: {
    color: colors.onSurfaceTertiary,
    fontSize: 12,
    marginTop: spacing.md,
    marginBottom: 6,
    fontWeight: "700",
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.sm,
    color: colors.onSurface,
  },
  textArea: { minHeight: 60, textAlignVertical: "top" },
  uploadBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandSecondary,
  },
  uploadTxt: { flex: 1, color: colors.brandPrimary, fontWeight: "700", fontSize: 13 },
  error: {
    marginTop: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.error + "10",
    color: colors.error,
    fontSize: 12,
    fontWeight: "700",
    borderWidth: 1,
    borderColor: colors.error + "40",
  },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.lg },
  btn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  btnSecondary: { backgroundColor: colors.surfaceTertiary },
  btnSecondaryTxt: { color: colors.onSurface, fontWeight: "700" },
  btnPrimary: { backgroundColor: colors.brandPrimary },
  btnPrimaryTxt: { color: colors.onBrandPrimary, fontWeight: "800" },
});
