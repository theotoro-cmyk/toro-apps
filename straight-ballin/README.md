# Straight Ballin

Application web statique, en français, pour les sessions de basketball à Mies. Le dossier `public` contient le site. PostgreSQL, Auth et le stockage du règlement sont dédiés à l’association dans le projet Supabase Straight Ballin, région Paris.

## Exploitation

- Hébergement proposé : Cloudflare Pages Free, dossier de sortie `public`, aucun build ni dépendance. Le code reste sur GitHub. L’URL HTTPS se partage sur WhatsApp. Safari et Chrome permettent d’ajouter l’application à l’écran d’accueil lorsque les icônes définitives sont en place.
- Les scripts `supabase/schema.sql` et `supabase/02_rpc_privileges.sql` sont à appliquer dans l’ordre sur un projet vide. `config.js` ne contient que l’URL et une clé publiable.
- Activer les connexions anonymes dans Supabase Auth avant d’ouvrir les inscriptions. Configurer un CAPTCHA compatible et son widget côté joueur avant ouverture publique, ainsi qu’une limite de création de sessions anonymes adaptée. Désactiver l’inscription nominative ouverte une fois le premier administrateur invité.
- Inviter l’administrateur dans Supabase Auth. Après confirmation de son adresse, associer son UUID dans `ballin_private.admins`. Dans l’application, ouvrir Administration et se connecter. Activer TOTP pour la salle, les règlements et les coordonnées bancaires.
- Enregistrer les dates confirmées par Mies. Saisir les fermetures avec leur facturabilité réelle. Les vacances scolaires de 2026 et 2027 proviennent du canton de Vaud et servent de repères. Les dimanches sans décision restent à confirmer.
- Chaque session possède son tarif horaire. Valider les coûts définitifs seulement après contrôle de la facturation. Les champs qui déterminent un coût définitif sont verrouillés. Les montants trimestriels sont la somme des arrondis au centime par session.
- Ajouter le PDF et contrôler sa lecture sur iPhone et Android avant diffusion. Toute nouvelle version remet le résumé en attente. Les coordonnées de paiement sont réservées aux administrateurs avec TOTP en attendant une décision de diffusion.
- Définir une durée de conservation des inscriptions avant lancement. Le nom n’est jamais affiché publiquement, mais il est nécessaire à la gestion interne. L’identité déclarée ne fait pas l’objet d’une vérification.
- Après chaque changement majeur, exporter la base via les outils officiels Supabase et copier les PDF du bucket séparément. Conserver les exports chiffrés et vérifier une restauration dans un projet isolé. Restaurer le frontend à partir d’un commit Git stable en cas de régression.
- Supabase Free : 500 Mo de base, 1 Go de fichiers, pause possible après une semaine d’inactivité et absence d’engagement de disponibilité. Téléverser des PDF de 10 Mo maximum. Cloudflare Pages Free : 500 builds par mois. Une application hors ligne affiche l’indisponibilité des données dynamiques.
