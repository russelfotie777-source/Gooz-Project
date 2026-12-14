<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * First introduction texts for the existing brands (by slug), written
     * from what each one actually has in the shop. Fills empty fields only,
     * plus the French field when it still holds exactly the one-sentence
     * description written in the admin before this (PREVIOUS): that sentence
     * opens the new text. Anything else an admin wrote is never replaced;
     * slugs missing here (or renamed since) are skipped.
     */
    public function up(): void
    {
        foreach (self::TEXTS as $slug => [$fr, $en]) {
            DB::table('brands')->where('slug', $slug)
                ->where(function ($query) use ($slug) {
                    $query->whereNull('description')->orWhere('description', '');
                    if (isset(self::PREVIOUS[$slug])) {
                        $query->orWhere('description', self::PREVIOUS[$slug]);
                    }
                })
                ->update(['description' => $fr]);
            DB::table('brands')->where('slug', $slug)->whereNull('description_en')->update(['description_en' => $en]);
        }

        Cache::forget('public:brands:v2');
    }

    public function down(): void
    {
        // Data only: can't tell these texts apart from ones edited since.
    }

    private const PREVIOUS = [
        'tenda' => 'Tenda conçoit des routeurs, répéteurs et équipements réseau WiFi fiables et abordables pour la maison et le bureau.',
        'pix-link' => 'Pix-Link propose des équipements réseau accessibles : switchs, répéteurs et solutions WiFi pour particuliers et professionnels.',
        'apc' => "APC (by Schneider Electric) est un leader mondial des solutions de protection électrique et d'alimentation de secours pour équipements sensibles.",
        'hikvision' => "Hikvision est le leader mondial de la vidéosurveillance : caméras IP, kits d'interphonie vidéo et solutions de sécurité intelligentes.",
        'hp' => "HP (Hewlett-Packard) est un fabricant américain reconnu d'ordinateurs, d'imprimantes et d'accessoires informatiques.",
        'baofeng' => 'Baofeng fabrique des talkies-walkies UHF/VHF fiables et abordables, largement utilisés pour un usage professionnel et personnel.',
        'tp-link' => "TP-Link est un fabricant mondial d'équipements réseau (routeurs, points d'accès, switches, caméras) reconnu pour son bon rapport qualité-prix.",
        'tiandy' => 'Tiandy est un fabricant chinois spécialisé dans les solutions de vidéosurveillance professionnelles : caméras IP et enregisteurs NVR.',
        'innova' => 'Innova propose des solutions de protection électrique pour équipements informatiques et domestiques, destinées à sécuriser les appareils contre les variations du courant.',
        'artsound' => 'ARTSOUND propose des accessoires électriques et audio pour le quotidien, à destination des particuliers.',
        'dcl' => 'DCL propose des solutions de vidéosurveillance pour sécuriser les domiciles, commerces et entreprises.',
    ];

    private const TEXTS = [
        'tenda' => [
            "Tenda conçoit des routeurs, répéteurs et équipements réseau WiFi fiables et abordables pour la maison et le bureau. Sur Shopitech, vous trouverez ses routeurs WiFi double bande et WiFi 6, ses switches réseau et switches PoE jusqu'à 24 ports, et ses caméras IP PoE à double éclairage pour la vidéosurveillance. Livraison à Douala et Yaoundé, paiement Mobile Money ou à la livraison.",
            'Tenda designs reliable, affordable WiFi routers, repeaters and networking gear for homes and offices. On Shopitech you will find its dual-band and WiFi 6 routers, network switches and PoE switches up to 24 ports, and its dual-light PoE IP cameras for video surveillance. Delivery in Douala and Yaoundé, pay by Mobile Money or on delivery.',
        ],
        'pix-link' => [
            "Pix-Link propose des équipements réseau accessibles : switchs, répéteurs et solutions WiFi pour particuliers et professionnels. Retrouvez ses répéteurs WiFi double bande à plusieurs antennes, ses routeurs 300 Mbps, ses switches 5 et 8 ports et ses clés WiFi USB, pour étendre ou partager votre connexion à petit prix.",
            'Pix-Link offers affordable networking gear: switches, repeaters and WiFi solutions for home and business users. Find its multi-antenna dual-band WiFi repeaters, 300 Mbps routers, 5- and 8-port switches and USB WiFi adapters, to extend or share your connection on a budget.',
        ],
        'apc' => [
            "APC (by Schneider Electric) est un leader mondial des solutions de protection électrique et d'alimentation de secours pour équipements sensibles. Nous proposons ses multiprises parafoudres 5 prises, qui protègent ordinateurs, téléviseurs, box et décodeurs contre les surtensions, fréquentes lors des orages et des retours de courant.",
            'APC (by Schneider Electric) is a world leader in power protection and backup power for sensitive equipment. We stock its 5-outlet surge-protected power strips, which protect computers, TVs, routers and decoders against the power surges common during storms and when the electricity comes back on.',
        ],
        'hikvision' => [
            "Hikvision est le leader mondial de la vidéosurveillance : caméras IP, kits d'interphonie vidéo et solutions de sécurité intelligentes. Sur Shopitech : caméras IP et analogiques (ColorVu, Smart Hybrid Light, PTZ), enregistreurs DVR Turbo HD et NVR PoE de 4 à 16 canaux, interphones vidéo, terminaux de contrôle d'accès à empreinte ou reconnaissance faciale, et kits d'alarme sans fil AX PRO.",
            "Hikvision is the world leader in video surveillance: IP cameras, video intercom kits and smart security solutions. On Shopitech: IP and analog cameras (ColorVu, Smart Hybrid Light, PTZ), Turbo HD DVRs and PoE NVRs from 4 to 16 channels, video intercoms, fingerprint and face-recognition access control terminals, and AX PRO wireless alarm kits.",
        ],
        'hp' => [
            "HP (Hewlett-Packard) est un fabricant américain reconnu d'ordinateurs, d'imprimantes et d'accessoires informatiques. Nous proposons des accessoires HP pour le quotidien : chargeurs d'ordinateur portable, souris sans fil, claviers filaires et clés USB.",
            'HP (Hewlett-Packard) is a well-known American maker of computers, printers and computer accessories. We stock everyday HP accessories: laptop chargers, wireless mice, wired keyboards and USB flash drives.',
        ],
        'baofeng' => [
            "Baofeng fabrique des talkies-walkies UHF/VHF fiables et abordables, largement utilisés pour un usage professionnel et personnel. Ses radios bibandes sont appréciées des agents de sécurité, des chantiers, des hôtels et des organisateurs d'événements pour communiquer sans réseau téléphonique.",
            'Baofeng makes reliable, affordable UHF/VHF walkie-talkies, widely used for work and personal use. Its dual-band radios are popular with security staff, building sites, hotels and event organisers who need to talk without a phone network.',
        ],
        'tp-link' => [
            "TP-Link est un fabricant mondial d'équipements réseau (routeurs, points d'accès, switches, caméras) reconnu pour son bon rapport qualité-prix. Sur Shopitech : routeurs Archer et TL-WR, routeur 4G TL-MR100, points d'accès WiFi 6 EAP intérieurs et extérieurs, antennes CPE 5 GHz longue portée, répéteurs et switches de 5 à 26 ports, dont des modèles PoE.",
            'TP-Link is a global maker of networking equipment (routers, access points, switches, cameras) known for its value for money. On Shopitech: Archer and TL-WR routers, the TL-MR100 4G router, indoor and outdoor EAP WiFi 6 access points, long-range 5 GHz CPE antennas, repeaters and switches from 5 to 26 ports, including PoE models.',
        ],
        'tiandy' => [
            "Tiandy est un fabricant chinois spécialisé dans les solutions de vidéosurveillance professionnelles : caméras IP et enregistreurs NVR. Ses équipements sont conçus pour les commerces, les entreprises et les sites qui ont besoin d'une surveillance fiable, de jour comme de nuit.",
            'Tiandy is a Chinese manufacturer specialising in professional video surveillance: IP cameras and NVR recorders. Its equipment is built for shops, businesses and sites that need reliable monitoring, day and night.',
        ],
        'ubiquiti' => [
            "Ubiquiti est une marque américaine de référence pour les réseaux sans fil professionnels. Nous proposons ses antennes extérieures NanoStation M2 airMAX, utilisées pour relier deux bâtiments ou diffuser internet sur de longues distances, ainsi que son injecteur PoE 48 V.",
            'Ubiquiti is a leading American brand for professional wireless networks. We stock its NanoStation M2 airMAX outdoor antennas, used to link two buildings or carry internet over long distances, and its 48 V PoE injector.',
        ],
        'wavlink' => [
            "Wavlink conçoit des solutions WiFi pour la maison et l'extérieur. Retrouvez ses répéteurs WiFi, ses routeurs double bande AC1200, ses points d'accès extérieurs AERIAL (dont un modèle WiFi 6 AX3000) et un routeur 4G LTE extérieur, pour couvrir une cour, un entrepôt ou un site isolé.",
            'Wavlink designs WiFi solutions for indoor and outdoor use. Find its WiFi repeaters, AC1200 dual-band routers, AERIAL outdoor access points (including a WiFi 6 AX3000 model) and an outdoor 4G LTE router, to cover a yard, a warehouse or a remote site.',
        ],
        'panasonic' => [
            "Panasonic est une marque japonaise d'électronique grand public et professionnelle, connue pour la qualité et la durabilité de ses produits. Ses références disponibles sur Shopitech sont présentées sur cette page.",
            'Panasonic is a Japanese consumer and professional electronics brand known for the quality and durability of its products. Its items available on Shopitech are listed on this page.',
        ],
        'sandisk' => [
            "SanDisk est une référence mondiale du stockage flash. Nous proposons ses clés USB Ultra Luxe en métal et ses cartes microSD Extreme PRO, rapides et fiables pour les smartphones, les caméras de surveillance, les dashcams et les appareils photo.",
            'SanDisk is a global reference in flash storage. We stock its metal Ultra Luxe USB flash drives and its Extreme PRO microSD cards, fast and reliable for smartphones, security cameras, dashcams and cameras.',
        ],
        'samsung' => [
            "Samsung est un fabricant sud-coréen d'électronique de premier plan. Sur Shopitech, retrouvez des chargeurs pour ordinateurs portables Samsung, pour remplacer un chargeur perdu ou défectueux.",
            'Samsung is a leading South Korean electronics manufacturer. On Shopitech, find chargers for Samsung laptops, to replace a lost or faulty charger.',
        ],
        'imation' => [
            "Imation est une marque de stockage de données connue pour ses supports fiables. Nous proposons ses clés USB, pratiques pour transporter et sauvegarder vos documents, photos et vidéos.",
            'Imation is a data storage brand known for reliable media. We stock its USB flash drives, handy for carrying and backing up your documents, photos and videos.',
        ],
        'logitech' => [
            "Logitech est le spécialiste suisse des souris, claviers et périphériques informatiques. Nous proposons ses souris sans fil M220 et M330 Silent Plus, silencieuses et confortables, idéales au bureau comme à la maison.",
            'Logitech is the Swiss specialist in mice, keyboards and computer peripherals. We stock its M220 and M330 Silent Plus wireless mice, quiet and comfortable, ideal at the office or at home.',
        ],
        'dell' => [
            "Dell est un fabricant américain d'ordinateurs, très présent dans les entreprises. Retrouvez des chargeurs pour ordinateurs portables Dell, à embout rond ou USB-C jusqu'à 130 W, pour remplacer un chargeur perdu ou défectueux.",
            'Dell is an American computer maker widely used in businesses. Find chargers for Dell laptops, with round or USB-C connectors up to 130 W, to replace a lost or faulty charger.',
        ],
        'komshine' => [
            "KomShine fabrique des outils de test et de mesure pour la fibre optique. Nous proposons son testeur PON en ligne 1310/1490/1550 nm, utilisé par les techniciens pour contrôler les signaux d'un réseau FTTH.",
            'KomShine makes test and measurement tools for fibre optics. We stock its 1310/1490/1550 nm in-line PON tester, used by technicians to check the signals on an FTTH network.',
        ],
        'huawei' => [
            "Huawei est un géant chinois des télécommunications et des réseaux. Nous proposons ses terminaux fibre GPON (ONT/ONU EchoLife), utilisés pour raccorder un domicile ou un bureau à un réseau fibre optique.",
            'Huawei is a Chinese telecoms and networking giant. We stock its GPON fibre terminals (EchoLife ONT/ONU), used to connect a home or office to a fibre-optic network.',
        ],
        'joinwit' => [
            "Joinwit fabrique des appareils de test pour la fibre optique. Son mini OTDR multifonction, avec localisateur visuel de défaut (VFL) et photomètre intégrés, permet aux techniciens de mesurer et de dépanner une liaison fibre.",
            "Joinwit makes test equipment for fibre optics. Its multi-function mini OTDR, with built-in visual fault locator (VFL) and power meter, lets technicians measure and troubleshoot a fibre link.",
        ],
        'grandstream' => [
            "Grandstream est un spécialiste de la téléphonie IP et des communications unifiées. Nous proposons son IPBX UCM6301 pour gérer le standard et les postes d'une entreprise, et ses téléphones IP GRP2601P et GXP1625 pour les bureaux.",
            'Grandstream specialises in IP telephony and unified communications. We stock its UCM6301 IP PBX to run a business phone system and extensions, and its GRP2601P and GXP1625 IP phones for each desk.',
        ],
        'asus' => [
            "Asus est un fabricant taïwanais d'ordinateurs portables et de composants. Retrouvez des chargeurs pour ordinateurs portables Asus, pour remplacer un chargeur perdu ou défectueux.",
            'Asus is a Taiwanese maker of laptops and components. Find chargers for Asus laptops, to replace a lost or faulty charger.',
        ],
        'lenovo' => [
            "Lenovo est l'un des premiers fabricants mondiaux d'ordinateurs, avec les gammes ThinkPad et IdeaPad. Nous proposons des chargeurs d'origine et compatibles pour ordinateurs portables Lenovo, en 20 V.",
            'Lenovo is one of the world\'s largest computer makers, with its ThinkPad and IdeaPad ranges. We stock original and compatible 20 V chargers for Lenovo laptops.',
        ],
        'cuanen' => [
            "CUANEN fabrique des piles pour les appareils du quotidien. Nous proposons ses piles AA (LR6) 1,5 V haute énergie, pour télécommandes, jouets, souris sans fil et petits appareils.",
            'CUANEN makes batteries for everyday devices. We stock its high-energy 1.5 V AA (LR6) batteries for remote controls, toys, wireless mice and small devices.',
        ],
        'handboss' => [
            "Handboss propose des produits d'entretien pour le matériel informatique. Sa mousse nettoyante universelle nettoie sans les abîmer les écrans, claviers, ordinateurs et téléphones.",
            'Handboss offers cleaning products for computer equipment. Its universal cleaning foam cleans screens, keyboards, computers and phones without damaging them.',
        ],
        'energizer' => [
            "Energizer est une marque américaine de piles reconnue pour sa longue durée. Nous proposons les piles alcalines Energizer Max AA, en lot de 4, pour télécommandes, jouets, souris et détecteurs.",
            'Energizer is an American battery brand known for long-lasting power. We stock Energizer Max AA alkaline batteries in packs of 4, for remote controls, toys, mice and detectors.',
        ],
        'jakarta-power' => [
            "Jakarta Power propose des piles alcalines à petit prix. Ses piles AA (LR6) 1,5 V conviennent aux télécommandes, horloges, jouets et petits appareils du quotidien.",
            'Jakarta Power offers low-cost alkaline batteries. Its 1.5 V AA (LR6) batteries suit remote controls, clocks, toys and other everyday devices.',
        ],
        'itechview' => [
            "iTechView propose du matériel de vidéosurveillance complet et accessible. Sur Shopitech : enregistreurs XVR et NVR de 4 à 32 canaux, caméras AHD et IP ColorVu qui filment en couleur la nuit, et kits prêts à installer de 4 ou 8 caméras IP avec NVR, pour équiper une maison, une boutique ou un entrepôt.",
            'iTechView offers complete, affordable video surveillance equipment. On Shopitech: XVR and NVR recorders from 4 to 32 channels, AHD and IP ColorVu cameras that film in colour at night, and ready-to-install kits of 4 or 8 IP cameras with an NVR, to equip a home, shop or warehouse.',
        ],
        'acer' => [
            "Acer est un fabricant taïwanais d'ordinateurs portables et de bureau. Retrouvez des chargeurs pour ordinateurs portables Acer à embout rond, 19 V 65 W, pour remplacer un chargeur perdu ou défectueux.",
            'Acer is a Taiwanese maker of laptops and desktops. Find round-tip 19 V 65 W chargers for Acer laptops, to replace a lost or faulty charger.',
        ],
        'western-digital' => [
            "Western Digital est un fabricant américain de disques durs et de solutions de stockage, dont la gamme WD Purple conçue pour la vidéosurveillance. Ses références disponibles sur Shopitech sont présentées sur cette page.",
            'Western Digital is an American maker of hard drives and storage solutions, including the WD Purple range built for video surveillance. Its items available on Shopitech are listed on this page.',
        ],
        'euronet' => [
            "Euronet propose des systèmes d'alarme pour la maison et les commerces. Son alarme antivol WiFi/GSM avec détecteur de mouvement vous prévient sur votre téléphone en cas d'intrusion.",
            'Euronet offers alarm systems for homes and shops. Its WiFi/GSM burglar alarm with motion detector alerts you on your phone if there is an intrusion.',
        ],
        'dtech' => [
            "DTECH fabrique des câbles, adaptateurs et extenders. Son extension USB 2.0 sur câble RJ45 permet de brancher un clavier, une souris ou une webcam jusqu'à 60 m de l'ordinateur.",
            'DTECH makes cables, adapters and extenders. Its USB 2.0 extender over RJ45 cable lets you connect a keyboard, mouse or webcam up to 60 m from the computer.',
        ],
        'sinotrack' => [
            "SinoTrack est un fabricant de traceurs GPS pour véhicules. Son modèle ST-901M permet de suivre une voiture ou une moto en temps réel depuis votre téléphone et de couper le moteur à distance en cas de vol.",
            'SinoTrack makes GPS trackers for vehicles. Its ST-901M lets you follow a car or motorbike live from your phone and cut the engine remotely if it is stolen.',
        ],
        'xprinter' => [
            "Xprinter est une marque d'imprimantes thermiques pour les points de vente. Son imprimante de tickets de caisse imprime vite et sans encre, pour les boutiques, supermarchés et restaurants.",
            'Xprinter is a brand of thermal printers for points of sale. Its receipt printer prints fast with no ink, for shops, supermarkets and restaurants.',
        ],
        'yaki' => [
            "YAKI propose des régulateurs de tension pour protéger vos appareils des variations du courant. Son modèle 500 VA stabilise l'alimentation d'un ordinateur, d'un téléviseur ou d'un décodeur.",
            'YAKI offers voltage regulators to protect your devices from power fluctuations. Its 500 VA model stabilises the supply to a computer, TV or decoder.',
        ],
        'binatone' => [
            "Binatone est une marque d'électroménager et d'électronique bien connue en Afrique. Son régulateur de tension 1000 VA protège vos appareils contre les baisses et les pics de tension.",
            'Binatone is a household appliance and electronics brand well known in Africa. Its 1000 VA voltage regulator protects your devices against voltage drops and spikes.',
        ],
        'aififa' => [
            "AIFIFA propose des accessoires d'installation. Ses clips de fixation pour câbles 8 mm, en lot de 100, permettent de fixer proprement câbles réseau, coaxiaux et électriques le long des murs.",
            'AIFIFA offers installation accessories. Its 8 mm cable clips, in packs of 100, keep network, coaxial and power cables neatly fixed along walls.',
        ],
        'comfast' => [
            "Comfast conçoit des équipements WiFi pour les professionnels. Son point d'accès mural CF-E533N, alimenté en PoE, apporte le WiFi dans chaque chambre d'hôtel, bureau ou appartement à partir d'une simple prise réseau.",
            'Comfast designs WiFi equipment for professionals. Its PoE-powered CF-E533N wall access point brings WiFi to each hotel room, office or flat from a single network socket.',
        ],
        'innova' => [
            "Innova propose des solutions de protection électrique pour équipements informatiques et domestiques, destinées à sécuriser les appareils contre les variations du courant. Son régulateur de tension 1000 VA stabilise l'alimentation de vos ordinateurs, téléviseurs et équipements réseau.",
            'Innova offers power protection for computer and household equipment, designed to keep devices safe from power fluctuations. Its 1000 VA voltage regulator stabilises the supply to your computers, TVs and network equipment.',
        ],
        'artsound' => [
            "ARTSOUND propose des accessoires électriques et audio pour le quotidien, à destination des particuliers. Son adaptateur de voyage universel 16 A permet de brancher vos appareils sur les prises européennes et britanniques.",
            'ARTSOUND offers everyday electrical and audio accessories for home users. Its universal 16 A travel adapter lets you plug your devices into European and UK sockets.',
        ],
        'dcl' => [
            "DCL propose des solutions de vidéosurveillance pour sécuriser les domiciles, commerces et entreprises. Ses kits de 4 ou 8 caméras analogiques réunissent tout le nécessaire pour équiper un site à moindre coût.",
            'DCL offers video surveillance solutions to secure homes, shops and businesses. Its kits of 4 or 8 analog cameras bring together everything needed to equip a site at low cost.',
        ],
    ];
};
