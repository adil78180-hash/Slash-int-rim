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

type UserOpt = { id: string; label: string };

type Props = {
  visible: boolean;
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

export default function UploadInvoiceModal({ visible, onClose, onCreated }: Props) {
  const [companies, setCompanies] = useState<UserOpt[]>([]);
  const [companyId, setCompanyId] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [number, setNumber] = useState("");
  const [periodStart, setPeriodStart] = useState<Date | null>(null);
  const [periodEnd, setPeriodEnd] = useState<Date | null>(null);
  const [subtotalHt, setSubtotalHt] = useState("");
  const [vatRate, setVatRate] = useState("20");
  const [totalTtc, setTotalTtc] = useState("");
  const [notes, setNotes] = useState("");
  const [pdfB64, setPdfB64] = useState<string | null>(null);
  const [pdfFilename, setPdfFilename] = useState<string | null>(null);
  const [pdfSize, setPdfSize] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setCompanyId("");
    setCompanyName("");
    setNumber("");
    setPeriodStart(null);
    setPeriodEnd(null);
    setSubtotalHt("");
    setVatRate("20");
    setTotalTtc("");
    setNotes("");
    setPdfB64(null);
    setPdfFilename(null);
    setPdfSize(0);
    setError(null);
    setSubmitting(false);
    (async () => {
      try {
        const r = await api<{ items: any[] }>("/admin/users?role=company");
        setCompanies(
          (r.items || []).map((u) => ({
            id: u.id,
            label: u.company_name || u.email,
          }))
        );
      } catch {
        // silent
      }
    })();
  }, [visible]);

  // Auto-compute TTC when HT + VAT is provided (unless user overrides)
  useEffect(() => {
    const ht = parseFloat(subtotalHt.replace(",", "."));
    const rate = parseFloat(vatRate.replace(",", ".")) / 100;
    if (isFinite(ht) && isFinite(rate)) {
      const ttc = ht * (1 + rate);
      setTotalTtc(ttc.toFixed(2));
    }
  }, [subtotalHt, vatRate]);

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
      if (a.size && a.size > 12 * 1024 * 1024) {
        setError("PDF trop volumineux (max 12 Mo)");
        return;
      }
      const b64 = await fileToBase64(a.uri);
      if (!b64) {
        setError("Impossible de lire le PDF");
        return;
      }
      setPdfB64(b64);
      setPdfFilename(a.name || "facture.pdf");
      setPdfSize(a.size || 0);
      setError(null);
    } catch (e: any) {
      setError(e?.message || "Erreur");
    }
  };

  const submit = async () => {
    setError(null);
    if (!companyId && !companyName.trim()) return setError("Entreprise requise");
    if (!periodStart || !periodEnd) return setError("Période requise");
    if (periodEnd < periodStart) return setError("Période invalide");
    const ht = parseFloat(subtotalHt.replace(",", "."));
    const rate = parseFloat(vatRate.replace(",", ".")) / 100;
    const ttc = parseFloat(totalTtc.replace(",", "."));
    if (!isFinite(ht) || ht <= 0) return setError("Montant HT invalide");
    if (!isFinite(ttc) || ttc <= 0) return setError("Montant TTC invalide");
    if (!isFinite(rate) || rate < 0) return setError("TVA invalide");
    if (!pdfB64) return setError("PDF de la facture requis");

    setSubmitting(true);
    try {
      await api("/admin/invoices/upload", {
        method: "POST",
        body: {
          number: number.trim() || null,
          company_id: companyId || null,
          company_name: companyName.trim() || null,
          period_start: periodStart.toISOString(),
          period_end: periodEnd.toISOString(),
          subtotal_ht: ht,
          vat_rate: rate,
          total_ttc: ttc,
          notes: notes.trim() || null,
          external_pdf_base64: pdfB64,
          external_filename: pdfFilename,
        },
      });
      onCreated();
      onClose();
    } catch (e: any) {
      setError(e?.message || "Erreur");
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
              <Text style={styles.title}>Téléverser une facture</Text>
              <Text style={styles.subtitle}>Import PDF d&apos;une facture déjà créée</Text>
            </View>
            <Pressable onPress={onClose} disabled={submitting}>
              <Ionicons name="close" size={22} color={colors.onSurface} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={{ paddingBottom: spacing.lg }}>
            <Text style={styles.label}>Entreprise</Text>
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
              placeholder="Raison sociale"
              placeholderTextColor={colors.muted}
              style={styles.input}
              editable={!companyId}
            />

            <Text style={styles.label}>N° facture (optionnel, sinon auto)</Text>
            <TextInput
              value={number}
              onChangeText={setNumber}
              placeholder="Ex. F-2025-042"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <Text style={styles.label}>Période — début</Text>
            <DateTimeField value={periodStart} onChange={setPeriodStart} placeholder="Début" />
            <Text style={styles.label}>Période — fin</Text>
            <DateTimeField value={periodEnd} onChange={setPeriodEnd} placeholder="Fin" />

            <View style={styles.row3}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Montant HT (€)</Text>
                <TextInput
                  value={subtotalHt}
                  onChangeText={setSubtotalHt}
                  placeholder="0.00"
                  keyboardType="decimal-pad"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
              <View style={{ width: 80 }}>
                <Text style={styles.label}>TVA %</Text>
                <TextInput
                  value={vatRate}
                  onChangeText={setVatRate}
                  placeholder="20"
                  keyboardType="decimal-pad"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Total TTC (€)</Text>
                <TextInput
                  value={totalTtc}
                  onChangeText={setTotalTtc}
                  placeholder="0.00"
                  keyboardType="decimal-pad"
                  placeholderTextColor={colors.muted}
                  style={styles.input}
                />
              </View>
            </View>

            <Text style={styles.label}>Notes (optionnel)</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Commentaires internes"
              placeholderTextColor={colors.muted}
              style={[styles.input, styles.textArea]}
              multiline
            />

            <Text style={styles.label}>PDF de la facture (obligatoire, max 12 Mo)</Text>
            <Pressable onPress={pickPdf} style={styles.uploadBtn} testID="upload-inv-pdf">
              <Ionicons name="cloud-upload-outline" size={20} color={colors.brandPrimary} />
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
                testID="submit-upload-invoice"
              >
                {submitting ? (
                  <ActivityIndicator color={colors.onBrandPrimary} />
                ) : (
                  <Text style={styles.btnPrimaryTxt}>Ajouter la facture</Text>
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
  row3: { flexDirection: "row", gap: spacing.sm },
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
