# 🚀 Déploiement Vercel — Slash Intérim

Ce guide décrit comment déployer **uniquement le frontend Expo Web** sur Vercel, en laissant le backend FastAPI là où il est (Emergent).

---

## 🎯 Architecture cible

```
┌───────────────────────────────┐          ┌────────────────────────────┐
│ Vercel                     │          │ Emergent (backend)          │
│ https://slash.vercel.app   │  ─────▶ │ https://booking-interim...  │
│ Expo Web (dist/)           │    /api  │ FastAPI + MongoDB           │
└─────────────────────────────────┘          └────────────────────────────┘
```

---

## 📝 Prochaines étapes

### 1) Pousser le code sur GitHub

Depuis Emergent, cliquez sur **Save to GitHub** dans le menu de droite.
Vous aurez ensuite un repo, ex: `github.com/mon-user/slash-interim`.

### 2) Créer le projet sur Vercel

1. Aller sur https://vercel.com/new
2. Cliquer **Import Git Repository** → sélectionner votre repo
3. Sur l’écran de config :
   - **Root Directory** → `frontend`
   - **Framework Preset** → `Other` (Vercel prendra en compte `vercel.json`)
   - **Build Command** → laisser vide (utilise le `buildCommand` de `vercel.json`)
   - **Output Directory** → laisser vide (utilise `dist`)
   - **Install Command** → laisser vide

### 3) Ajouter la variable d’environnement (CRITIQUE)

Dans l’onglet **Environment Variables** du projet Vercel :

| Nom                          | Valeur                                                 | Env         |
|------------------------------|--------------------------------------------------------|-------------|
| `EXPO_PUBLIC_BACKEND_URL`    | `https://VOTRE-BACKEND.emergent.host`                  | Production, Preview, Development |

> ⚠️ **Sans cette variable**, le frontend Vercel ne saura pas où appeler les APIs et affichera des erreurs "Failed to fetch".
>
> Le nom **doit** commencer par `EXPO_PUBLIC_` sinon Expo ne l’inline pas dans le bundle web.

### 4) Déployer

Cliquer **Deploy**. Le build prend ~2-3 minutes.

Vercel génère une URL type `https://slash-interim.vercel.app` — vous pouvez y attacher votre propre domaine plus tard (`slash-interim.fr` → Vercel).

### 5) Tester le partage d’une mission

Une fois déployé :

- Copier l’ID d’une mission depuis l’admin (ex `3ac0e74e-...`)
- Ouvrir `https://slash-interim.vercel.app/m/3ac0e74e-...`
- ✅ La page publique doit s’afficher (sans login) avec le bouton “Postuler”.

---

## 🔐 CORS côté backend

Le backend accepte déjà `allow_origins=["*"]` (voir `/app/backend/server.py`), donc pas de configuration CORS supplémentaire nécessaire.

> Pour un durcissement de production, remplacez `["*"]` par une liste explicite :
> ```python
> allow_origins=[
>     "https://slash-interim.vercel.app",
>     "https://slash-interim.fr",  # si vous ajoutez un domaine custom
> ]
> ```

---

## 🗳️ Alternative : déploiement 100% Emergent

Si vous préférez rester sur Emergent, cliquez simplement sur le bouton **Publish** en haut à droite. Si le frontend continue de renvoyer 404, contactez le support Emergent depuis l’app — le problème est que le build ne pousse pas `frontend/dist` en single-service mode.

---

## 🧩 Debug rapide

### Le build Vercel échoue
- Vérifier que le **Root Directory** est bien `frontend` (pas `/`).
- Vérifier les logs Vercel → souvent un warning sur `expo doctor`. Vous pouvez ignorer.

### La page charge mais "Failed to fetch"
- La variable `EXPO_PUBLIC_BACKEND_URL` n’est pas configurée ou pas ré-déployée.
- Faites un **Redeploy** après ajout de la variable.

### 404 sur `/m/xxx` en direct
- Vérifier que `vercel.json` contient bien la règle `rewrites` (elle est déjà présente dans le fichier fourni).

---

## ✅ Checklist finale avant de partager le lien

- [ ] `EXPO_PUBLIC_BACKEND_URL` configuré dans Vercel
- [ ] URL `https://xxx.vercel.app/m/{ID}` charge une mission ouverte
- [ ] Le bouton "Postuler" redirige vers `/register`
- [ ] Login candidat existant fonctionne depuis Vercel
- [ ] (optionnel) Domaine custom attaché
