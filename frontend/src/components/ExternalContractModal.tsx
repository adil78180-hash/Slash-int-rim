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

type ContractType = "mission" | "mise_a_disposition";

type Motif = { key: string; label: string };
type UserOpt = { id: string; label: string };

type Props = {
  visible: boolean;
  defaultType?: ContractType;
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

export default function ExternalContractModal({
  visible,
  defaultType = "mission",
  onClose,
  onCreated,
}: Props) {
  const [type, setType] = useState<ContractType>(defaultType);
  const [missionTitle, setMissionTitle] = useState("");
  const [location, setLocation] = useState("");
  const [start, setStart] = useState<Date | null>(null);
  const [end, setEnd] = useState<Date | null>(null);
  const [hourlyRate, setHourlyRate] = useState("");
  const [motif, setMotif] = useState<string | null>(null);
  const [motifs, setMotifs] = useState<Motif[]>([]);
  const [candidates, setCandidates] = useState<UserOpt[]>([]);
  const [companies, setCompanies] = useState<UserOpt[]>([]);
  const [candidateId, setCandidateId] = useState<string>("");
  const [candidateName, setCandidateName] = useState("");
  const [companyId, setCompanyId] = useState<string>("");
  const [companyName, setCompanyName] = useState("");
  const [notes, setNotes] = useState("");
  const [pdfB64, setPdfB64] = useState<string | null>(null);
  const [pdfFilename, setPdfFilename] = useState<string | null>(null);
  const [pdfSize, setPdfSize] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setType(defaultType);
    setMissionTitle("");
    setLocation("");
    setStart(null);
    setEnd(null);
    setHourlyRate("");
    setMotif(null);
    setCandidateId("");
    setCandidateName("");
    setCompanyId("");
    setCompanyName("");
    setNotes("");
    setPdfB64(null);
    setPdfFilename(null);
    setPdfSize(0);
    setError(null);

    (async () => {
      try {
        const [mres, cres, ers] = await Promise.all([
          api<{ items: Motif[] }>("/admin/motifs"),
          api<{ items: any[] }>("/admin/users?role=candidate"),
          api<{ items: any[] }>("/admin/users?role=company"),
        ]);
        setMotifs(mres.items || []);
        setCandidates(
          (cres.items || []).map((u) => ({
            id: u.id,
            label: u.full_name || u.email,
          }))
        );
        setCompanies(
          (ers.items || []).map((u) => ({
            id: u.id,
            label: u.company_name || u.email,
          }))
        );
      } catch (e: any) {
        // Silent — form still usable with free-text names
      }
    })();
  }, [visible, defaultType]);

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
    if (type === "mission" && !candidateId && !candidateName.trim()) {
      return setError("Nom de l'intérimaire requis");
    }
    if (type === "mise_a_disposition" && !companyId && !companyName.trim()) {
      return setError("Nom de l'entreprise requis");
    }

    setSubmitting(true);
    try {
      await api("/admin/contracts", {
        method: "POST",
        body: {
          type,
          mission_title: missionTitle.trim(),
          location: location.trim(),
          start_date: start.toISOString(),
          end_date: end.toISOString(),
          hourly_rate: rate,
          motif: motif || null,
          notes: notes.trim() || null,
          candidate_id: candidateId || null,
          candidate_name: candidateName.trim() || null,
          company_id: companyId || null,
          company_name: companyName.trim() || null,
          external_pdf_base64: pdfB64,
          external_filename: pdfFilename,
        },
      });
      onCreated();
      onClose();
    } catch (e: any) {
      setError(e?.message || "Erreur lors de la création");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>Nouveau contrat externe</Text>
            <Pressable onPress={onClose} disabled={submitting} testID="close-external-modal">
              <Ionicons name="close" size={22} color={colors.onSurface} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={{ paddingBottom: spacing.lg }}>
            {/* Type */}
            <Text style={styles.label}>Type de contrat</Text>
            <View style={styles.rowChips}>
              {(["mission", "mise_a_disposition"] as ContractType[]).map((t) => (
                <Pressable
                  key={t}
                  onPress={() => setType(t)}
                  style={[styles.chip, type === t && styles.chipActive]}
                  testID={`type-${t}`}
                >
                  <Text style={[styles.chipTxt, type === t && styles.chipTxtActive]}>
                    {t === "mission" ? "Contrat de mission" : "Mise à disposition"}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* Mission title */}
            <Text style={styles.label}>Intitulé du poste / mission</Text>
            <TextInput
              value={missionTitle}
              onChangeText={setMissionTitle}
              placeholder="Ex. Cariste manutentionnaire"
              placeholderTextColor={colors.muted}
              style={styles.input}
              testID="ext-mission-title"
            />

            {/* Location */}
            <Text style={styles.label}>Lieu</Text>
            <TextInput
              value={location}
              onChangeText={setLocation}
              placeholder="Ex. 75015 Paris"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            {/* Dates */}
            <Text style={styles.label}>Début</Text>
            <DateTimeField value={start} onChange={setStart} placeholder="Choisir la date et l'heure de début" />
            <Text style={styles.label}>Fin</Text>
            <DateTimeField value={end} onChange={setEnd} placeholder="Choisir la date et l'heure de fin" />

            {/* Hourly rate */}
            <Text style={styles.label}>Taux horaire entreprise (€/h)</Text>
            <TextInput
              value={hourlyRate}
              onChangeText={setHourlyRate}
              placeholder="Ex. 22.50"
              keyboardType="decimal-pad"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            {/* Motif */}
            <Text style={styles.label}>Motif légal (optionnel)</Text>
            <View style={styles.rowChipsWrap}>
              <Pressable
                onPress={() => setMotif(null)}
                style={[styles.chip, motif === null && styles.chipActive]}
              >
                <Text style={[styles.chipTxt, motif === null && styles.chipTxtActive]}>Aucun</Text>
              </Pressable>
              {motifs.map((m) => (
                <Pressable
                  key={m.key}
                  onPress={() => setMotif(m.key)}
                  style={[styles.chip, motif === m.key && styles.chipActive]}
                >
                  <Text
                    style={[styles.chipTxt, motif === m.key && styles.chipTxtActive]}
                    numberOfLines={1}
                  >
                    {m.label}
                  </Text>
                </Pressable>
              ))}
            </View>

            {/* Candidate */}
            {type === "mission" && (
              <>
                <Text style={styles.label}>Intérimaire</Text>
                <View style={styles.rowChipsWrap}>
                  <Pressable
                    onPress={() => setCandidateId("")}
                    style={[styles.chip, candidateId === "" && styles.chipActive]}
                  >
                    <Text style={[styles.chipTxt, candidateId === "" && styles.chipTxtActive]}>
                      Saisie libre
                    </Text>
                  </Pressable>
                  {candidates.slice(0, 20).map((u) => (
                    <Pressable
                      key={u.id}
                      onPress={() => {
                        setCandidateId(u.id);
                        setCandidateName(u.label);
                      }}
                      style={[styles.chip, candidateId === u.id && styles.chipActive]}
                    >
                      <Text
                        style={[styles.chipTxt, candidateId === u.id && styles.chipTxtActive]}
                        numberOfLines={1}
                      >
                        {u.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  value={candidateName}
                  onChangeText={setCandidateName}
                  placeholder="Nom complet de l'intérimaire"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  editable={!candidateId}
                />
              </>
            )}

            {/* Company */}
            {type === "mise_a_disposition" && (
              <>
                <Text style={styles.label}>Entreprise utilisatrice</Text>
                <View style={styles.rowChipsWrap}>
                  <Pressable
                    onPress={() => setCompanyId("")}
                    style={[styles.chip, companyId === "" && styles.chipActive]}
                  >
                    <Text style={[styles.chipTxt, companyId === "" && styles.chipTxtActive]}>
                      Saisie libre
                    </Text>
                  </Pressable>
                  {companies.slice(0, 20).map((u) => (
                    <Pressable
                      key={u.id}
                      onPress={() => {
                        setCompanyId(u.id);
                        setCompanyName(u.label);
                      }}
                      style={[styles.chip, companyId === u.id && styles.chipActive]}
                    >
                      <Text
                        style={[styles.chipTxt, companyId === u.id && styles.chipTxtActive]}
                        numberOfLines={1}
                      >
                        {u.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  value={companyName}
                  onChangeText={setCompanyName}
                  placeholder="Raison sociale de l'entreprise"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                  editable={!companyId}
                />
              </>
            )}

            {/* Notes */}
            <Text style={styles.label}>Notes internes (optionnel)</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Commentaires réservés à l'administration"
              placeholderTextColor={colors.muted}
              style={[styles.input, styles.textArea]}
              multiline
            />

            {/* PDF upload */}
            <Text style={styles.label}>PDF signé (optionnel — max 8 Mo)</Text>
            <Pressable onPress={pickPdf} style={styles.uploadBtn} testID="pick-pdf">
              <Ionicons name="document-attach" size={18} color={colors.brandPrimary} />
              <Text style={styles.uploadTxt}>
                {pdfFilename
                  ? `${pdfFilename} (${Math.round(pdfSize / 1024)} Ko)`
                  : "Choisir un fichier PDF"}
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
            <Text style={styles.hint}>
              Si aucun PDF n'est joint, un contrat sera généré automatiquement à partir du
              modèle légal Slash Intérim.
            </Text>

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
                testID="submit-external-contract"
              >
                {submitting ? (
                  <ActivityIndicator color={colors.onBrandPrimary} />
                ) : (
                  <Text style={styles.btnPrimaryTxt}>Créer le contrat</Text>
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
    alignItems: "center",
    paddingBottom: spacing.sm,
  },
  title: { fontSize: 18, fontWeight: "800", color: colors.onSurface },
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
  rowChips: { flexDirection: "row", gap: spacing.xs },
  rowChipsWrap: { flexDirection: "row", gap: spacing.xs, flexWrap: "wrap", marginBottom: 6 },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: 200,
  },
  chipActive: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  chipTxt: { fontSize: 12, color: colors.onSurfaceTertiary, fontWeight: "700" },
  chipTxtActive: { color: colors.onBrandPrimary },
  uploadBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandSecondary,
  },
  uploadTxt: { flex: 1, color: colors.brandPrimary, fontWeight: "700", fontSize: 13 },
  hint: { color: colors.muted, fontSize: 11, marginTop: 4 },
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
