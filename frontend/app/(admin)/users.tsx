import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, User } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";

type Filter = "all" | "candidate" | "company" | "admin" | "inactive";

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "Tous" },
  { value: "candidate", label: "Candidats" },
  { value: "company", label: "Entreprises" },
  { value: "admin", label: "Admins" },
  { value: "inactive", label: "Désactivés" },
];

export default function AdminUsers() {
  const [users, setUsers] = useState<User[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (filter === "candidate" || filter === "company" || filter === "admin") {
        qs.set("role", filter);
      } else if (filter === "inactive") {
        qs.set("active", "false");
      }
      if (q.trim()) qs.set("q", q.trim());
      const data = await api<{ items: User[] }>(`/admin/users?${qs.toString()}`);
      setUsers(data.items);
    } catch {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filter, q]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Text style={styles.title}>Utilisateurs</Text>
        <Pressable
          testID="create-user-btn"
          onPress={() => router.push("/admin-create-user")}
          style={styles.createBtn}
        >
          <Ionicons name="add" size={20} color={colors.onBrandPrimary} />
          <Text style={styles.createTxt}>Nouveau</Text>
        </Pressable>
      </View>

      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput
          testID="admin-users-search"
          placeholder="Rechercher par nom, email, ville..."
          placeholderTextColor={colors.muted}
          value={q}
          onChangeText={setQ}
          onSubmitEditing={load}
          returnKeyType="search"
          style={styles.searchInput}
        />
      </View>

      <View style={styles.chipRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipContent}
        >
          {FILTERS.map((f) => {
            const sel = f.value === filter;
            return (
              <Pressable
                key={f.value}
                testID={`filter-${f.value}`}
                onPress={() => setFilter(f.value)}
                style={[styles.chip, sel && styles.chipSelected]}
              >
                <Text style={[styles.chipTxt, sel && styles.chipTxtSelected]}>
                  {f.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xl }} />
      ) : (
        <FlatList
          data={users}
          keyExtractor={(u) => u.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); load(); }}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="people-outline" size={32} color={colors.muted} />
              <Text style={styles.emptyTxt}>Aucun utilisateur ne correspond.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              testID={`admin-user-${item.id}`}
              onPress={() => router.push(`/admin-user/${item.id}`)}
              style={styles.card}
            >
              <View
                style={[
                  styles.avatar,
                  item.role === "admin" && { backgroundColor: colors.error },
                  item.role === "company" && { backgroundColor: colors.brandPrimary },
                  item.role === "candidate" && { backgroundColor: colors.success },
                ]}
              >
                <Ionicons
                  name={
                    item.role === "admin"
                      ? "shield-checkmark"
                      : item.role === "company"
                      ? "business"
                      : "person"
                  }
                  size={18}
                  color={colors.onBrandPrimary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.name} numberOfLines={1}>
                  {item.role === "company"
                    ? item.company_name || item.full_name || item.email
                    : item.full_name || item.email}
                </Text>
                <Text style={styles.meta} numberOfLines={1}>
                  {item.email}
                </Text>
                <View style={styles.metaRow}>
                  <View style={styles.roleBadge}>
                    <Text style={styles.roleBadgeTxt}>
                      {item.role === "candidate" ? "Candidat" : item.role === "company" ? "Entreprise" : "Admin"}
                    </Text>
                  </View>
                  {item.city ? (
                    <Text style={styles.metaSmall}>· {item.city}</Text>
                  ) : null}
                  {!item.active && (
                    <View style={styles.inactiveBadge}>
                      <Text style={styles.inactiveTxt}>Désactivé</Text>
                    </View>
                  )}
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  title: { fontSize: 24, fontWeight: "700", color: colors.onSurface },
  createBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  createTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 13 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  searchInput: { flex: 1, paddingVertical: 10, color: colors.onSurface, fontSize: 14 },
  chipRow: { height: 56, justifyContent: "center" },
  chipContent: { paddingHorizontal: spacing.lg, gap: spacing.sm, alignItems: "center" },
  chip: {
    flexShrink: 0,
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: "center",
  },
  chipSelected: { backgroundColor: colors.surfaceInverse, borderColor: colors.surfaceInverse },
  chipTxt: { fontSize: 13, color: colors.onSurfaceTertiary, fontWeight: "600" },
  chipTxtSelected: { color: colors.onSurfaceInverse },
  list: { padding: spacing.lg, paddingTop: spacing.sm, gap: spacing.sm, paddingBottom: spacing.xxxl },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  name: { color: colors.onSurface, fontWeight: "700", fontSize: 15 },
  meta: { color: colors.muted, fontSize: 12 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs, marginTop: 4 },
  roleBadge: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  roleBadgeTxt: { color: colors.onBrandSecondary, fontSize: 10, fontWeight: "700" },
  metaSmall: { color: colors.muted, fontSize: 11 },
  inactiveBadge: {
    backgroundColor: colors.error + "22",
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  inactiveTxt: { color: colors.error, fontSize: 10, fontWeight: "700" },
  empty: { alignItems: "center", padding: spacing.xxl, gap: spacing.sm },
  emptyTxt: { color: colors.muted, fontSize: 13 },
});
