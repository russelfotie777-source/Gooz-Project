<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * First introduction texts for the existing categories (by slug), written
     * from what each one actually holds. Only fills empty fields: a text an
     * admin already wrote is never replaced, and slugs missing here (or
     * renamed since) are simply skipped. Editable afterwards in the admin.
     */
    public function up(): void
    {
        foreach (self::TEXTS as $slug => [$fr, $en]) {
            DB::table('categories')->where('slug', $slug)->whereNull('description')->update(['description' => $fr]);
            DB::table('categories')->where('slug', $slug)->whereNull('description_en')->update(['description_en' => $en]);
        }

        Cache::forget('public:categories:v3');
    }

    public function down(): void
    {
        // Data only: can't tell these texts apart from ones edited since.
    }

    private const TEXTS = [
        'reseau-wifi' => [
            "Tout le matériel pour installer ou renforcer un réseau internet à la maison, au bureau ou en entreprise : routeurs WiFi, points d'accès intérieurs et extérieurs, répéteurs, switches, modems 4G/5G et accessoires de câblage. Vous y trouverez les marques TP-Link, Tenda, Ubiquiti, Wavlink et Pix-Link, pour couvrir toute une maison, relier deux bâtiments en WiFi longue portée ou équiper une PME. Commandez en ligne sur Shopitech, avec livraison à Douala et Yaoundé.",
            'Everything you need to set up or extend an internet network at home, in the office or across a business: WiFi routers, indoor and outdoor access points, repeaters, switches, 4G/5G modems and cabling accessories. Choose from TP-Link, Tenda, Ubiquiti, Wavlink and Pix-Link to cover a whole house, link two buildings with long-range WiFi or equip a small business. Order online from Shopitech with delivery in Douala and Yaoundé.',
        ],
        'videosurveillance-securite' => [
            "Protégez votre maison, votre boutique ou vos locaux avec notre sélection de vidéosurveillance : caméras analogiques et IP (bullet, dôme, PTZ, ColorVu en couleur la nuit, caméras solaires), kits complets de 4 ou 8 caméras, enregistreurs DVR, XVR et NVR, interphones et alarmes. Nous proposons notamment Hikvision, iTechView et Tenda, ainsi que tous les accessoires d'installation : câble coaxial, connecteurs, alimentations et switches PoE. Livraison à Douala et Yaoundé, paiement Mobile Money ou à la livraison.",
            'Protect your home, shop or premises with our video surveillance range: analog and IP cameras (bullet, dome, PTZ, full-colour ColorVu night vision, solar cameras), complete 4- or 8-camera kits, DVR, XVR and NVR recorders, intercoms and alarms. Brands include Hikvision, iTechView and Tenda, along with all the installation accessories: coaxial cable, connectors, power supplies and PoE switches. Delivery in Douala and Yaoundé, pay by Mobile Money or on delivery.',
        ],
        'radio-communication' => [
            "Restez joignable et coordonnez vos équipes : talkies-walkies bibande UHF/VHF Baofeng, téléphones fixes et téléphones IP Grandstream, ainsi que des émetteurs-récepteurs vidéo (baluns) pour transporter le signal de vos caméras sur câble réseau. Une sélection pratique pour les entreprises, les chantiers, les agents de sécurité et les événements.",
            'Stay reachable and keep your teams coordinated: Baofeng dual-band UHF/VHF walkie-talkies, desk phones and Grandstream IP phones, plus video transceivers (baluns) that carry your camera signal over network cable. A practical range for businesses, building sites, security staff and events.',
        ],
        'cablage' => [
            "Câbles, connecteurs et outils pour un câblage propre et durable : rouleaux de câble réseau Cat5e, Cat6 et Cat6A, câble coaxial pour la vidéosurveillance, prises et plaques murales RJ45, embases keystone, boîtes de raccordement étanches, clips de fixation, chevilles et testeurs de câbles. De quoi réaliser une installation réseau ou de vidéosurveillance de A à Z, chez vous ou chez vos clients.",
            'Cables, connectors and tools for clean, long-lasting cabling: Cat5e, Cat6 and Cat6A network cable reels, coaxial cable for CCTV, RJ45 wall sockets and faceplates, keystone jacks, waterproof junction boxes, cable clips, wall plugs and cable testers. Everything to complete a network or CCTV installation from start to finish, for yourself or for your customers.',
        ],
        'routeurs' => [
            "Choisissez le routeur adapté à votre connexion : routeurs WiFi double bande AC1200, modèles N300 économiques, et routeurs 4G LTE avec emplacement pour carte SIM pour avoir internet sans ligne fixe. Les marques TP-Link (Archer, TL-WR), Tenda et Pix-Link couvrent aussi bien les besoins d'un appartement que ceux d'un petit bureau. Comparez le débit et le nombre d'antennes, puis commandez avec livraison à Douala et Yaoundé.",
            'Pick the right router for your connection: AC1200 dual-band WiFi routers, budget N300 models and 4G LTE routers with a SIM card slot for internet without a fixed line. TP-Link (Archer, TL-WR), Tenda and Pix-Link cover the needs of a flat as well as a small office. Compare speeds and antenna counts, then order with delivery in Douala and Yaoundé.',
        ],
        'points-d-acces-wifi' => [
            "Étendez la couverture WiFi d'un bureau, d'un hôtel ou d'un site extérieur avec des points d'accès professionnels : plafonniers WiFi 6 TP-Link EAP, points d'accès muraux PoE, modèles extérieurs étanches, et antennes 5 GHz (TP-Link CPE, Ubiquiti NanoStation, Wavlink) pour relier deux bâtiments sur de longues distances. La plupart s'alimentent par le câble réseau grâce au PoE, sans prise électrique à proximité.",
            'Extend WiFi coverage across an office, a hotel or an outdoor site with professional access points: TP-Link EAP WiFi 6 ceiling units, PoE wall-mounted access points, weatherproof outdoor models and 5 GHz antennas (TP-Link CPE, Ubiquiti NanoStation, Wavlink) to link two buildings over long distances. Most are powered through the network cable via PoE, with no power outlet needed nearby.',
        ],
        'repeteurs-amplificateurs-wifi' => [
            "Une chambre ou un étage où le WiFi ne passe pas ? Un répéteur (ou amplificateur) WiFi capte le signal de votre box ou de votre routeur et le rediffuse plus loin. Nous proposons des modèles compacts à brancher sur une prise (TP-Link, Tenda), des répéteurs double bande AC1200 à plusieurs antennes (Pix-Link, Wavlink) pour les grandes maisons, ainsi que des modèles extérieurs.",
            "A bedroom or a floor where the WiFi doesn't reach? A WiFi repeater (or booster) picks up the signal from your box or router and rebroadcasts it further. We offer compact plug-in models (TP-Link, Tenda), multi-antenna AC1200 dual-band repeaters (Pix-Link, Wavlink) for larger homes, and outdoor models.",
        ],
        'switches-reseau' => [
            "Un switch réseau (commutateur) multiplie les prises Ethernet pour connecter en filaire ordinateurs, imprimantes, caméras IP et points d'accès. Trouvez des switches de 5 à 16 ports et plus, en 10/100 Mbps ou Gigabit, en boîtier plastique ou métal, signés TP-Link, Tenda ou Pix-Link. Pour alimenter des caméras ou des points d'accès par le câble, consultez aussi nos switches PoE.",
            'A network switch adds Ethernet ports so you can wire up computers, printers, IP cameras and access points. Find switches from 5 to 16 ports and more, 10/100 Mbps or Gigabit, in plastic or metal cases, from TP-Link, Tenda and Pix-Link. To power cameras or access points through the cable, see our PoE switches too.',
        ],
        'switches-poe' => [
            "Un switch PoE fait passer à la fois les données et l'électricité dans le câble réseau : idéal pour alimenter caméras IP, points d'accès WiFi ou téléphones IP sans installer de prise à côté de chaque appareil. Nous proposons des switches PoE Tenda et TP-Link de 4 à 24 ports, en 10/100 Mbps ou Gigabit, avec ports SFP pour la fibre sur les modèles les plus complets, ainsi que des rallonges PoE.",
            'A PoE switch carries both data and power over the network cable: ideal for powering IP cameras, WiFi access points or IP phones without installing an outlet next to each device. We offer Tenda and TP-Link PoE switches from 4 to 24 ports, 10/100 Mbps or Gigabit, with SFP fibre ports on the most complete models, plus PoE extenders.',
        ],
        'modems-4g-5g' => [
            "Pas de fibre ni d'ADSL ? Un modem ou routeur 4G/5G se connecte avec une simple carte SIM et partage internet en WiFi avec tous vos appareils. Nos modèles conviennent à la maison, au bureau, en boutique ou sur un chantier, dont des modèles à écran LCD et le routeur TP-Link TL-MR100. Pensez aussi au mini onduleur 12 V pour garder internet pendant les coupures d'électricité.",
            'No fibre or ADSL? A 4G/5G modem or router connects with a simple SIM card and shares internet over WiFi with all your devices. Our models suit homes, offices, shops and building sites, including models with an LCD screen and the TP-Link TL-MR100 router. Consider the 12 V mini UPS too, to keep the internet on during power cuts.',
        ],
        'enregistreurs-nvr-dvr' => [
            "L'enregistreur est le cœur d'un système de vidéosurveillance : il enregistre les images de vos caméras sur disque dur et permet de les consulter à distance sur votre téléphone. Choisissez un DVR ou XVR pour des caméras analogiques (Turbo HD, AHD), ou un NVR pour des caméras IP, de 4 à 32 canaux, avec ou sans ports PoE intégrés. Marques disponibles : Hikvision et iTechView.",
            'The recorder is the heart of a video surveillance system: it stores your camera footage on a hard drive and lets you view it remotely on your phone. Choose a DVR or XVR for analog cameras (Turbo HD, AHD) or an NVR for IP cameras, from 4 to 32 channels, with or without built-in PoE ports. Available brands: Hikvision and iTechView.',
        ],
        'controle-d-acces-interphonie' => [
            "Contrôlez qui entre chez vous ou dans vos locaux : interphones et visiophones filaires ou sans fil, terminaux biométriques à empreinte digitale ou à reconnaissance faciale (Hikvision, ZKTeco), serrures connectées à empreinte et Bluetooth, boutons de sortie et badges RFID. Des solutions pour les maisons, les immeubles, les bureaux et les entreprises qui veulent suivre les entrées et sorties de leur personnel.",
            'Control who enters your home or premises: wired or wireless door phones and video intercoms, fingerprint and face-recognition biometric terminals (Hikvision, ZKTeco), fingerprint and Bluetooth smart locks, exit buttons and RFID badges. Solutions for homes, apartment buildings, offices and businesses that want to track staff comings and goings.',
        ],
        'cartes-rfid-badges' => [
            "Badges et cartes RFID pour vos contrôleurs d'accès, pointeuses et serrures électroniques : un badge par personne pour ouvrir une porte, enregistrer les entrées et sorties ou gérer les accès de vos employés. Vérifiez la compatibilité avec votre lecteur, et retrouvez les terminaux dans la catégorie Contrôle d'accès & Interphonie.",
            'RFID cards and badges for your access controllers, time clocks and electronic locks: one badge per person to open a door, log entries and exits or manage staff access. Check compatibility with your reader, and find matching terminals in the Access control & Intercom category.',
        ],
        'chargeurs-ordinateur-portable' => [
            "Chargeur perdu ou en panne ? Retrouvez des chargeurs pour ordinateurs portables HP, Dell, Lenovo, Acer, Asus et Samsung, à embout rond ou USB-C, de 65 W à 130 W, ainsi qu'un chargeur universel multi-embouts. Pour bien choisir, comparez la tension (V), l'intensité (A) et la forme de l'embout indiquées sous votre ordinateur ou sur votre ancien chargeur.",
            'Lost or broken charger? Find chargers for HP, Dell, Lenovo, Acer, Asus and Samsung laptops, with round or USB-C connectors, from 65 W to 130 W, plus a universal multi-tip charger. To choose the right one, match the voltage (V), current (A) and connector shape shown under your laptop or on your old charger.',
        ],
        'adaptateurs-secteur' => [
            "Adaptateurs secteur AC/DC pour alimenter caméras, routeurs, box, bandes LED et petits appareils électroniques : 5 V, 9 V et 12 V, de 2 A à 5 A, avec gros ou petit embout. Vérifiez la tension, l'intensité et le diamètre de la fiche de votre appareil avant de commander : une tension inadaptée peut l'endommager.",
            "AC/DC power adapters for cameras, routers, set-top boxes, LED strips and small electronics: 5 V, 9 V and 12 V, from 2 A to 5 A, with large or small barrel plugs. Check your device's voltage, current and plug size before ordering: the wrong voltage can damage it.",
        ],
        'cables-hdmi' => [
            "Câbles HDMI pour relier un ordinateur, un décodeur, une console ou une box TV à un téléviseur, un écran ou un vidéoprojecteur : modèles classiques, haute vitesse 4K, et câbles HDMI à fibre optique pour les grandes longueurs sans perte de qualité. Pour afficher une source sur plusieurs écrans ou plus loin, voyez aussi nos splitters et extenders HDMI.",
            'HDMI cables to connect a computer, decoder, console or TV box to a TV, monitor or projector: standard models, 4K high-speed cables and fibre-optic HDMI cables for long runs without loss of quality. To show one source on several screens or further away, see our HDMI splitters and extenders too.',
        ],
        'cables-vga' => [
            "Câbles VGA mâle-mâle blindés pour raccorder un ordinateur, un enregistreur de vidéosurveillance ou un vidéoprojecteur à un écran équipé d'une entrée VGA. Le blindage limite les interférences et garde une image nette. Besoin de passer au HDMI ? Consultez nos câbles et adaptateurs.",
            'Shielded male-to-male VGA cables to connect a computer, CCTV recorder or projector to a screen with a VGA input. Shielding reduces interference and keeps the picture sharp. Moving to HDMI? See our cables and adapters.',
        ],
        'cables-audio-video' => [
            "Câbles audio et vidéo pour vos installations : câbles jack et AV pour enceintes et téléviseurs, câbles DisplayPort vers HDMI, et câble coaxial RG59 avec alimentation intégrée pour les caméras de vidéosurveillance analogiques.",
            'Audio and video cables for your setups: jack and AV cables for speakers and TVs, DisplayPort to HDMI cables, and RG59 coaxial cable with built-in power for analog CCTV cameras.',
        ],
        'cables-d-alimentation' => [
            "Cordons d'alimentation secteur pour ordinateurs, écrans, imprimantes, téléviseurs et chargeurs : câble C13 pour PC et écran, cordon trèfle (« Mickey ») pour chargeurs de portable, cordon en 8 pour petits appareils, et câble avec prise à fusible 13 A. Remplacez un câble perdu ou abîmé sans changer d'appareil.",
            "Mains power cords for computers, monitors, printers, TVs and chargers: C13 cable for PCs and monitors, cloverleaf (\"Mickey Mouse\") cord for laptop chargers, figure-8 cord for small devices, and a cable with a 13 A fused plug. Replace a lost or damaged cable without replacing the device.",
        ],
        'cables-reseau-rj45' => [
            "Tout pour le réseau filaire : rouleaux de câble Cat5e, Cat6, Cat6A et Cat7 de 305 ou 500 m pour l'intérieur ou l'extérieur, cordons de brassage RJ45 prêts à l'emploi, connecteurs, manchons, keystones, prises et plaques murales, et outils de dénudage. Un câblage Ethernet de qualité garantit une connexion stable à vos ordinateurs, caméras IP et points d'accès.",
            'Everything for wired networks: 305 m or 500 m reels of Cat5e, Cat6, Cat6A and Cat7 cable for indoor or outdoor use, ready-made RJ45 patch cords, connectors, boots, keystones, wall sockets and faceplates, and stripping tools. Quality Ethernet cabling keeps your computers, IP cameras and access points reliably connected.',
        ],
        'fibre-optique' => [
            "Matériel de fibre optique pour les installateurs et les fournisseurs d'accès : câble FTTH en rouleau, jarretières SC/UPC et SC/APC, modules SFP, convertisseurs de média fibre-Ethernet, terminaux GPON/ONT Huawei et récepteurs optiques FTTH/CATV, ainsi que des outils de mesure et de terminaison (photomètre, testeur PON, kit de terminaison).",
            'Fibre-optic equipment for installers and internet providers: FTTH cable reels, SC/UPC and SC/APC patch cords, SFP modules, fibre-to-Ethernet media converters, Huawei GPON/ONT terminals and FTTH/CATV optical receivers, plus measuring and termination tools (power meter, PON tester, termination kit).',
        ],
        'cles-usb-stockage' => [
            "Clés USB SanDisk, HP et Imation pour transporter, sauvegarder et partager vos fichiers, de l'USB 2.0 à l'USB 3.1 selon les modèles. Choisissez la capacité adaptée à vos documents, photos ou vidéos, et préférez l'USB 3 pour des transferts plus rapides.",
            'SanDisk, HP and Imation USB flash drives to carry, back up and share your files, from USB 2.0 to USB 3.1 depending on the model. Pick the capacity that fits your documents, photos or videos, and go for USB 3 for faster transfers.',
        ],
        'cartes-memoire' => [
            "Cartes mémoire microSD SanDisk pour smartphones, caméras de surveillance, dashcams, appareils photo et drones. La gamme Extreme PRO offre des vitesses élevées pour filmer en haute définition et enregistrer en continu.",
            'SanDisk microSD memory cards for smartphones, security cameras, dashcams, cameras and drones. The Extreme PRO range delivers high speeds for HD filming and continuous recording.',
        ],
        'disques-durs' => [
            "Stockage pour vos ordinateurs et vos systèmes de vidéosurveillance : le disque dur d'un enregistreur DVR ou NVR conserve plusieurs jours, voire plusieurs semaines d'images de vos caméras. Pour un enregistreur, privilégiez un disque conçu pour la surveillance, prévu pour fonctionner 24 h/24.",
            'Storage for your computers and video surveillance systems: the hard drive in a DVR or NVR keeps days or even weeks of camera footage. For a recorder, prefer a surveillance-grade drive built to run 24/7.',
        ],
        'claviers' => [
            "Claviers filaires pour le bureau et la maison, comme le HP K1600 ergonomique et silencieux, et autocollants de clavier multilingues (français, anglais, arabe, chinois) pour adapter un clavier existant. Retrouvez aussi nos ensembles clavier-souris.",
            'Wired keyboards for the office and home, such as the ergonomic, quiet HP K1600, plus multilingual keyboard stickers (French, English, Arabic, Chinese) to adapt an existing keyboard. See our keyboard and mouse sets too.',
        ],
        'souris' => [
            "Souris filaires et sans fil pour ordinateur fixe ou portable : Logitech M170, M220 et M330 silencieuses, HP S1000, et modèles rechargeables USB/Bluetooth. Une souris sans fil libère votre bureau ; une souris filaire ne demande ni pile ni recharge.",
            'Wired and wireless mice for desktops and laptops: Logitech M170, M220 and the silent M330, HP S1000, and rechargeable USB/Bluetooth models. A wireless mouse frees up your desk; a wired one needs no batteries or charging.',
        ],
        'kits-clavier-souris' => [
            "Ensembles clavier et souris assortis : sans fil pour un bureau dégagé, ou filaires et lumineux pour le jeu et le travail le soir. Une solution simple et économique pour équiper un poste de travail, une salle informatique ou remplacer un clavier usé.",
            'Matching keyboard and mouse sets: wireless for a clutter-free desk, or wired and backlit for gaming and working at night. A simple, affordable way to equip a workstation or computer room, or to replace a worn-out keyboard.',
        ],
        'telephonie-ip' => [
            "Équipez votre entreprise d'une téléphonie moderne avec Grandstream : l'IPBX UCM6301 pour gérer vos lignes, vos postes et votre standard, et les téléphones IP GRP2601P et GXP1625 pour les bureaux. La téléphonie IP passe par votre réseau informatique et rend gratuits les appels internes entre postes.",
            "Give your business a modern phone system with Grandstream: the UCM6301 IP PBX to manage your lines, extensions and switchboard, and the GRP2601P and GXP1625 IP phones for each desk. IP telephony runs over your computer network and makes internal calls between extensions free.",
        ],
        'baies-informatiques-racks' => [
            "Organisez votre local technique avec des baies de brassage 19 pouces, des panneaux de brassage Cat6 24 ports, des passe-câbles, des multiprises PDU rackables et des testeurs de câbles. Une baie bien rangée protège vos switches, routeurs et enregistreurs, facilite la maintenance et évite les erreurs de câblage.",
            'Organise your server room with 19-inch network cabinets, 24-port Cat6 patch panels, cable managers, rack-mount PDUs and cable testers. A tidy rack protects your switches, routers and recorders, makes maintenance easier and avoids cabling mistakes.',
        ],
        'connecteurs-adaptateurs-divers' => [
            "Adaptateurs et connecteurs pour toutes les situations : hubs USB-C 4, 8 et 11 en 1 pour MacBook et PC portables, adaptateurs de voyage, prises connectées WiFi compatibles Alexa et Google Home, connecteurs DC pour caméras et LED, extensions USB sur câble RJ45 et convertisseurs fibre-Ethernet.",
            'Adapters and connectors for every situation: 4-, 8- and 11-in-1 USB-C hubs for MacBooks and laptops, travel adapters, WiFi smart plugs compatible with Alexa and Google Home, DC connectors for cameras and LEDs, USB extenders over RJ45 cable and fibre-to-Ethernet converters.',
        ],
        'extenders-convertisseurs' => [
            "Transportez un signal plus loin ou vers plusieurs écrans : extenders HDMI sur câble RJ45 (jusqu'à 60 m) ou sans fil, splitters et commutateurs HDMI 4K, extensions USB sur câble réseau et convertisseurs de média fibre. Des solutions pratiques pour les salles de réunion, l'affichage dynamique et les installations de vidéosurveillance.",
            'Carry a signal further or to several screens: HDMI extenders over RJ45 cable (up to 60 m) or wireless, 4K HDMI splitters and switches, USB extenders over network cable and fibre media converters. Practical solutions for meeting rooms, digital signage and video surveillance installations.',
        ],
        'accessoires-informatiques-divers' => [
            "Les petits accessoires qui facilitent le quotidien informatique et les installations : testeurs de câbles réseau, pointeurs laser pour présentations, clips et chevilles de fixation, adaptateurs de voyage, cordons d'alimentation, autocollants de clavier et bien d'autres. Une catégorie à parcourir pour compléter votre commande.",
            'The small accessories that make everyday computing and installations easier: network cable testers, presentation laser pointers, cable clips and wall plugs, travel adapters, power cords, keyboard stickers and more. A category worth browsing to complete your order.',
        ],
        'injecteurs-poe' => [
            "Un injecteur PoE ajoute l'alimentation électrique dans un câble réseau pour alimenter une caméra IP, un point d'accès ou une antenne extérieure sans switch PoE. Nous proposons des injecteurs 12 V et 48 V, dont un modèle Ubiquiti, ainsi qu'une rallonge PoE 4 ports pour brancher plusieurs caméras sur un seul câble.",
            'A PoE injector adds power to a network cable to run an IP camera, access point or outdoor antenna without a PoE switch. We offer 12 V and 48 V injectors, including a Ubiquiti model, plus a 4-port PoE extender to connect several cameras on a single cable.',
        ],
        'materiels-et-accessoires-optique' => [
            "Outils et accessoires pour déployer et dépanner un réseau fibre : photomètres (mesureurs de puissance optique), testeurs PON 1310/1490/1550 nm, kits de terminaison, modules SFP monomodes, jarretières SC, récepteurs optiques FTTH et terminaux ONU Huawei. Du matériel destiné aux techniciens et aux fournisseurs d'accès internet.",
            'Tools and accessories to deploy and troubleshoot fibre networks: optical power meters, 1310/1490/1550 nm PON testers, termination kits, single-mode SFP modules, SC patch cords, FTTH optical receivers and Huawei ONU terminals. Equipment for technicians and internet service providers.',
        ],
        'box-tv-multimedia' => [
            "Transformez votre téléviseur en centre multimédia avec une box TV ou une clé de jeu : streaming vidéo, applications et jeux, avec manettes incluses sur certains modèles. Un simple branchement HDMI suffit pour en profiter.",
            'Turn your TV into a media centre with a TV box or gaming stick: video streaming, apps and games, with controllers included on some models. A single HDMI connection is all it takes.',
        ],
        'piles-batteries' => [
            "Piles alcalines AA (LR6) Energizer Max et Jakarta Power, et piles salines pour télécommandes, souris sans fil, jouets, détecteurs et petits appareils du quotidien.",
            'Energizer Max and Jakarta Power AA (LR6) alkaline batteries, and zinc-carbon batteries for remote controls, wireless mice, toys, detectors and other everyday devices.',
        ],
        'materiel-de-caisse' => [
            "Équipez votre point de vente : imprimante de tickets thermique Xprinter, lecteur de codes-barres laser USB, et compteuse de billets avec détection des faux billets (UV, magnétique). Le matériel essentiel pour encaisser plus vite et sécuriser votre caisse en boutique, au supermarché ou au restaurant.",
            'Equip your point of sale: Xprinter thermal receipt printer, USB laser barcode scanner, and a banknote counter with counterfeit detection (UV, magnetic). The essentials to check out customers faster and secure your till in a shop, supermarket or restaurant.',
        ],
        'alarmes-detecteurs' => [
            "Alarmes antivol et détecteurs pour la maison et les locaux professionnels : kit d'alarme sans fil Hikvision AX PRO, alarme WiFi/GSM Euronet avec détecteur de mouvement, et détecteurs de mouvement sans fil 433 MHz. À combiner avec la vidéosurveillance pour une protection complète.",
            'Burglar alarms and detectors for homes and business premises: Hikvision AX PRO wireless alarm kit, Euronet WiFi/GSM alarm with motion detector, and 433 MHz wireless motion detectors. Combine them with video surveillance for complete protection.',
        ],
        'supports-tv' => [
            "Supports muraux pour fixer un téléviseur ou un écran plat LED, LCD ou OLED, de 14 à 42 pouces. Un gain de place au salon, dans la chambre ou en boutique, et un écran à la bonne hauteur.",
            'Wall mounts for LED, LCD or OLED TVs and flat screens from 14 to 42 inches. Save space in the living room, bedroom or shop, with the screen at the right height.',
        ],
        'traceurs-gps' => [
            "Traceurs GPS pour suivre en temps réel la position d'une voiture, d'une moto ou d'un objet depuis votre téléphone : modèles GeoTag, SinoTrack ST-901M avec coupure moteur à distance, et petit traceur type AirTag sans carte SIM. Idéal pour les flottes de véhicules, les taxis, les motos et la sécurité de vos biens.",
            'GPS trackers to follow the live position of a car, motorbike or item from your phone: GeoTag models, the SinoTrack ST-901M with remote engine cut-off, and a small AirTag-style tracker with no SIM card. Ideal for vehicle fleets, taxis, motorbikes and keeping your belongings safe.',
        ],
    ];
};
