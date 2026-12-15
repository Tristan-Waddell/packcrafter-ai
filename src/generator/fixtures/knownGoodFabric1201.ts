import { createGenerationSpecification } from '../contract';
import type {
  EnvironmentSupport,
  ModrinthPackManifest,
  PackProofInput,
  SelectedModrinthVersion,
  VersionDependency,
} from '../validation/types';

interface PinnedVersionInput {
  slug: string;
  projectId: string;
  versionId: string;
  versionNumber: string;
  filename: string;
  url: string;
  size: number;
  sha1: string;
  sha512: string;
  gameVersions?: readonly string[];
  loaders?: readonly string[];
  client?: EnvironmentSupport;
  server?: EnvironmentSupport;
  dependencies?: readonly VersionDependency[];
}

function pinned(input: PinnedVersionInput): SelectedModrinthVersion {
  return Object.freeze({
    source: 'modrinth',
    projectId: input.projectId,
    slug: input.slug,
    versionId: input.versionId,
    versionNumber: input.versionNumber,
    releaseType: 'release',
    gameVersions: Object.freeze([...(input.gameVersions ?? ['1.20.1'])]),
    loaders: Object.freeze([...(input.loaders ?? ['fabric'])]),
    side: Object.freeze({
      client: input.client ?? 'optional',
      server: input.server ?? 'optional',
    }),
    dependencies: Object.freeze([...(input.dependencies ?? [])]),
    file: Object.freeze({
      filename: input.filename,
      url: input.url,
      size: input.size,
      hashes: Object.freeze({ sha1: input.sha1, sha512: input.sha512 }),
    }),
  });
}

const requiresFabricApi: readonly VersionDependency[] = Object.freeze([
  { projectId: 'P7dR8mSH', versionId: null, type: 'required' },
]);

/**
 * Reviewed from Modrinth's public API on 2026-07-21. This snapshot is fixed on
 * purpose; live provider changes must not make compatibility tests nondeterministic.
 */
export const KNOWN_GOOD_FABRIC_1201_VERSIONS: readonly SelectedModrinthVersion[] = Object.freeze([
  pinned({
    slug: 'fabric-api', projectId: 'P7dR8mSH', versionId: 'xhLT3C5f', versionNumber: '0.92.11+1.20.1',
    filename: 'fabric-api-0.92.11+1.20.1.jar', url: 'https://cdn.modrinth.com/data/P7dR8mSH/versions/xhLT3C5f/fabric-api-0.92.11%2B1.20.1.jar', size: 2137144,
    sha1: '2824689367eec2b52c6085e968343751137e66bf', sha512: 'fb8d9d5c5ee387b12770fcef1cb4327f1575bd21606f1a268c9eff43fd3697cf0a3af55dd688cdc913f1423737f8905e13282eb69dd69f0995c32d6e620efb3f',
  }),
  pinned({
    slug: 'lithium', projectId: 'gvQqBUqZ', versionId: 'iEcXOkz4', versionNumber: 'mc1.20.1-0.11.4-fabric',
    filename: 'lithium-fabric-mc1.20.1-0.11.4.jar', url: 'https://cdn.modrinth.com/data/gvQqBUqZ/versions/iEcXOkz4/lithium-fabric-mc1.20.1-0.11.4.jar', size: 691483,
    sha1: '048227ed60a3005cf9fa55880dfe0cf20b0ba680', sha512: '31938b7e849609892ffa1710e41f2e163d11876f824452540658c4b53cd13c666dbdad8d200989461932bd9952814c5943e64252530c72bdd5d8641775151500',
  }),
  pinned({
    slug: 'ferrite-core', projectId: 'uXXizFIs', versionId: 'unerR5MN', versionNumber: '6.0.1',
    filename: 'ferritecore-6.0.1-fabric.jar', url: 'https://cdn.modrinth.com/data/uXXizFIs/versions/unerR5MN/ferritecore-6.0.1-fabric.jar', size: 125197,
    sha1: '8fa3b84fc5860dbc30fdf8cced02af68dffcf3fa', sha512: '9b7dc686bfa7937815d88c7bbc6908857cd6646b05e7a96ddbdcada328a385bd4ba056532cd1d7df9d2d7f4265fd48bd49ff683f217f6d4e817177b87f6bc457',
  }),
  pinned({
    slug: 'krypton', projectId: 'fQEb0iXm', versionId: 'jiDwS0W1', versionNumber: '0.2.3',
    filename: 'krypton-0.2.3.jar', url: 'https://cdn.modrinth.com/data/fQEb0iXm/versions/jiDwS0W1/krypton-0.2.3.jar', size: 185895,
    sha1: '4d499819effd8afe811e5d93952fcc46765a00df', sha512: '92b73a70737cfc1daebca211bd1525de7684b554be392714ee29cbd558f2a27a8bdda22accbe9176d6e531d74f9bf77798c28c3e8559c970f607422b6038bc9e',
  }),
  pinned({
    slug: 'modernfix', projectId: 'nmDcB62a', versionId: 'rPmgLeZC', versionNumber: '5.25.2+mc1.20.1',
    filename: 'modernfix-fabric-5.25.2+mc1.20.1.jar', url: 'https://cdn.modrinth.com/data/nmDcB62a/versions/rPmgLeZC/modernfix-fabric-5.25.2%2Bmc1.20.1.jar', size: 545175,
    sha1: 'be03b9eb570c1e9df7593e68623f0fecbd039460', sha512: '878e39d182767ffd08ad6a3539fae780739129db133abe02b9b73dc3df6e1ac9ddbe509620356b0aae5e7bfbed535d0e18741703334317a16fefef820269da2d',
  }),
  pinned({
    slug: 'no-chat-reports', projectId: 'qQyHxfxd', versionId: 'HeZZR2kF', versionNumber: 'Fabric-1.20.1-v2.2.2',
    filename: 'NoChatReports-FABRIC-1.20.1-v2.2.2.jar', url: 'https://cdn.modrinth.com/data/qQyHxfxd/versions/HeZZR2kF/NoChatReports-FABRIC-1.20.1-v2.2.2.jar', size: 619812,
    sha1: 'b99f23fb76aad5a944400717e6d71aa011c4d7f7', sha512: '3213e37fc12205e49f69a6c295c8c3237d8464d63dedbfbac4901892752741d22ebf7e1b40d6683143e70ca158fc95b00c2af177a1263038edce9a46b6cbeb79',
    dependencies: [
      { projectId: 'mOgUt4GM', versionId: 'eTCL1uh8', type: 'optional' },
      { projectId: '9s6osm5g', versionId: 's7VTKfLA', type: 'optional' },
      { projectId: 'P7dR8mSH', versionId: 'XheZ9iGK', type: 'embedded' },
    ],
  }),
  pinned({
    slug: 'memoryleakfix', projectId: 'NRjRiSSD', versionId: '5xvCCRjJ', versionNumber: 'v1.1.5',
    filename: 'memoryleakfix-fabric-1.17+-1.1.5.jar', url: 'https://cdn.modrinth.com/data/NRjRiSSD/versions/5xvCCRjJ/memoryleakfix-fabric-1.17%2B-1.1.5.jar', size: 49334,
    sha1: '784bbbe9c64ac9d3d4ad19786c02291e607fcf4e', sha512: 'a7bf7429340d076f4b30602bc714280c3f5cb8e814e76e89296c8155e3355b33304a148e9218378a3383127e95b7ba47402506c687f1d58609704fe8cc60ab93',
  }),
  pinned({
    slug: 'clumps', projectId: 'Wnxd13zP', versionId: 'hefSwtn6', versionNumber: '12.0.0.4',
    filename: 'Clumps-fabric-1.20.1-12.0.0.4.jar', url: 'https://cdn.modrinth.com/data/Wnxd13zP/versions/hefSwtn6/Clumps-fabric-1.20.1-12.0.0.4.jar', size: 21987,
    sha1: 'a20cfe0b0ee0b897887f81c4919af9d220ba22e7', sha512: '2235d29b1239d5526035bffd547d35fe33b9e737d3e75cd341f6689d9cd834d0a7dc03ed80748772162cd9595ba08e7a0ab51221bc145a8fd979d596c3967544', dependencies: requiresFabricApi,
  }),
  pinned({
    slug: 'lazydfu', projectId: 'hvFnDODi', versionId: '4SHylIO9', versionNumber: '0.1.3',
    filename: 'lazydfu-0.1.3.jar', url: 'https://cdn.modrinth.com/data/hvFnDODi/versions/0.1.3/lazydfu-0.1.3.jar', size: 14531,
    sha1: '0dfa8b03ed408fb7fdada29e01cfebba02af1049', sha512: 'dc3766352c645f6da92b13000dffa80584ee58093c925c2154eb3c125a2b2f9a3af298202e2658b039c6ee41e81ca9a2e9d4b942561f7085239dd4421e0cce0a',
  }),
  pinned({
    slug: 'chunky', projectId: 'fALzjamp', versionId: 'NHWYq9at', versionNumber: '1.3.146',
    filename: 'Chunky-1.3.146.jar', url: 'https://cdn.modrinth.com/data/fALzjamp/versions/NHWYq9at/Chunky-1.3.146.jar', size: 344004,
    sha1: 'b5672d69dc2b210ab2165a27afc03a424fa2b46a', sha512: '9dbb82993302a8dfbe6ce1f46a051d72b5ada924424f4e23674ce660d209257584159a33248fa9247793e9ba03d3a117299ce1ff6685f06a7fb87c96504459aa', dependencies: requiresFabricApi,
  }),
  pinned({
    slug: 'spark', projectId: 'l6YH9Als', versionId: 'XGW2fviP', versionNumber: '1.10.53-fabric',
    filename: 'spark-1.10.53-fabric.jar', url: 'https://cdn.modrinth.com/data/l6YH9Als/versions/XGW2fviP/spark-1.10.53-fabric.jar', size: 3082974,
    sha1: '252de323db10d2b49ef74f8e7a6a5c72929be140', sha512: 'ce6e8f7071bb37369ad3e90d844926b424e82d0fe0ffd0db7058abddc9cfcdd594e145c9395677ad70ec532f3da0b23b6862d1f1c20f7600263c215abb4fcea7',
  }),
  pinned({
    slug: 'fabric-language-kotlin', projectId: 'Ha28R6CL', versionId: 'bdhiINYC', versionNumber: '1.13.13+kotlin.2.4.10',
    filename: 'fabric-language-kotlin-1.13.13+kotlin.2.4.10.jar', url: 'https://cdn.modrinth.com/data/Ha28R6CL/versions/bdhiINYC/fabric-language-kotlin-1.13.13%2Bkotlin.2.4.10.jar', size: 8076363,
    sha1: '620cb137a9dc69ce86f3114f19d9eedab16366f5', sha512: '9a63c35a550b0362b7b25ff045d93709c7b0dae08c89076cba422813fdfb9e5f5dd021ed3afac9f82e74e95b88c249e8f68b240717151540ca3e88cc27fb9c77',
  }),
  pinned({
    slug: 'cloth-config', projectId: '9s6osm5g', versionId: '2xQdCMyG', versionNumber: '11.1.136+fabric',
    filename: 'cloth-config-11.1.136-fabric.jar', url: 'https://cdn.modrinth.com/data/9s6osm5g/versions/2xQdCMyG/cloth-config-11.1.136-fabric.jar', size: 1172214,
    sha1: 'd5fe84a0cc9ed5c7290a76ba570e1f8716afecab', sha512: '2da85c071c854223cc30c8e46794391b77e53f28ecdbbde59dc83b3dbbdfc74be9e68da9ed464e7f98b4361033899ba4f681ebff1f35edc2c60e599a59796f1c',
  }),
  pinned({
    slug: 'architectury-api', projectId: 'lhGA9TYQ', versionId: 'WbL7MStR', versionNumber: '9.2.14+fabric',
    filename: 'architectury-9.2.14-fabric.jar', url: 'https://cdn.modrinth.com/data/lhGA9TYQ/versions/WbL7MStR/architectury-9.2.14-fabric.jar', size: 585207,
    sha1: '4fa65e32dbf63a871a30fe8ec6fbff9a4b8d007d', sha512: '4cb8f009fd522d68a795d2cf5a657bdbe248b32ba7c33cd968f5ab521e9d60e198f8a3f6c50e7d960a2b8f50375116be0db1fd44b5710ea758697d8ea70d15de', dependencies: requiresFabricApi, client: 'required', server: 'required',
  }),
  pinned({
    slug: 'yacl', projectId: '1eAoo2KR', versionId: 'dvS5DjUA', versionNumber: '3.6.6+1.20.1-fabric',
    filename: 'yet_another_config_lib_v3-3.6.6+1.20.1-fabric.jar', url: 'https://cdn.modrinth.com/data/1eAoo2KR/versions/dvS5DjUA/yet_another_config_lib_v3-3.6.6%2B1.20.1-fabric.jar', size: 1294234,
    sha1: 'dc5ac6c6c4d1e48e8e520b9a41b41e704e82cf55', sha512: '20f282b3cdaec7c83a96840edb756336677c5816ed943145022f1ce1eafac0c9aa7c621939e15abe6f4309626738bc56d3d1b8434f5175d22e7409108630b02b', dependencies: requiresFabricApi,
  }),
  pinned({
    slug: 'balm', projectId: 'MBAkmtvl', versionId: 'sWBQARQL', versionNumber: '7.3.41+fabric-1.20.1',
    filename: 'balm-fabric-1.20.1-7.3.41.jar', url: 'https://cdn.modrinth.com/data/MBAkmtvl/versions/sWBQARQL/balm-fabric-1.20.1-7.3.41.jar', size: 577494,
    sha1: 'fbec1dc356d60efb59bf653cb6e055d561510267', sha512: '18d908991eb74c32c87ce95acf594c74cf3d319e4b3c56b12c811eb88409a3d048053082c4963c792c893210a6aadbf28c0959d75cfb74f63120bcc9c8ee7212', dependencies: requiresFabricApi,
  }),
  pinned({
    slug: 'collective', projectId: 'e0M1UDsY', versionId: 'ZrHXYjUf', versionNumber: '1.20.1-8.39-fabric+forge+neo',
    filename: 'collective-1.20.1-8.39.jar', url: 'https://cdn.modrinth.com/data/e0M1UDsY/versions/ZrHXYjUf/collective-1.20.1-8.39.jar', size: 745947,
    sha1: '4622cf120fd3eb82972dc6634d6a5910d04e3c91', sha512: '8772b683cb4d4d5ec15a995c717dec553d0ab07f43f310fc5e34de40216ad90abc4aaa22b035a0c387c35b9804655fdeda0edca8ced45ee9588f7b6a8e3a0e85', loaders: ['fabric', 'forge', 'neoforge', 'quilt'],
  }),
  pinned({
    slug: 'midnightlib', projectId: 'codAaoxh', versionId: 'rXX4FCV8', versionNumber: '1.9.3+1.20.1-fabric',
    filename: 'midnightlib-fabric-1.9.3+1.20.1.jar', url: 'https://cdn.modrinth.com/data/codAaoxh/versions/rXX4FCV8/midnightlib-fabric-1.9.3%2B1.20.1.jar', size: 59401,
    sha1: 'fe3ad2975295cf1c5eaa47b83d84a9c7a4c00f8f', sha512: 'a35f2fb5f186622c437afbff5887a67191453926f187455216302647a9b2699c8e3fc1c9152deda1dd02f212a7986f50daf6fe3fe53e5d57baaab3b468e11f05', dependencies: requiresFabricApi,
  }),
  pinned({
    slug: 'forge-config-api-port', projectId: 'ohNO6lps', versionId: 'HvR3IdRE', versionNumber: 'v8.0.3-1.20.1-Fabric',
    filename: 'ForgeConfigAPIPort-v8.0.3-1.20.1-Fabric.jar', url: 'https://cdn.modrinth.com/data/ohNO6lps/versions/HvR3IdRE/ForgeConfigAPIPort-v8.0.3-1.20.1-Fabric.jar', size: 396628,
    sha1: '41f146d16a37f62e84e60cab226058d1a87f9cec', sha512: '15144d6d7b74dfbe2eede6e3b0aa0c841670be1bd6121608bc28f3b1e46846ccd36b506060a081c988da96cf46fce8bf2e55601e3934b9a52d22dc2fa6cbfd32', dependencies: [
      ...requiresFabricApi,
      { projectId: '5WeWGLoJ', versionId: null, type: 'optional' },
    ],
  }),
  pinned({
    slug: 'badpackets', projectId: 'ftdbN0KK', versionId: 'JjLWLyDz', versionNumber: 'fabric-0.4.3',
    filename: 'badpackets-fabric-0.4.3.jar', url: 'https://cdn.modrinth.com/data/ftdbN0KK/versions/JjLWLyDz/badpackets-fabric-0.4.3.jar', size: 27655,
    sha1: '87b7ef4e9c9bff0fd8cdcc79156e9c7ac7b26690', sha512: '2375bf680a6bc716808735e4258408212609480c1088c6249c8a6dbb450429e81de02891a4b412fcafe588d3b521e68f33918b8f99bb425e7dc79f212c924b9c',
  }),
]);

export const KNOWN_GOOD_FABRIC_1201_SPECIFICATION = createGenerationSpecification({
  theme: 'known-good compatibility and launch fixture',
  targetModCount: 20,
});

export const KNOWN_GOOD_FABRIC_1201_MANIFEST: ModrinthPackManifest = Object.freeze({
  formatVersion: 1,
  game: 'minecraft',
  versionId: 'packcrafter-known-good-fabric-1.20.1-v1',
  name: 'PackCrafter Known-Good Fabric 1.20.1 Fixture',
  summary: 'Pinned compatibility and dedicated-server launch fixture.',
  files: Object.freeze(KNOWN_GOOD_FABRIC_1201_VERSIONS.map((version) => Object.freeze({
    path: `mods/${version.file.filename}`,
    hashes: Object.freeze({ ...version.file.hashes }),
    env: Object.freeze({ ...version.side }),
    downloads: Object.freeze([version.file.url]),
    fileSize: version.file.size,
  }))),
  dependencies: Object.freeze({
    minecraft: KNOWN_GOOD_FABRIC_1201_SPECIFICATION.platform.minecraftVersion,
    'fabric-loader': KNOWN_GOOD_FABRIC_1201_SPECIFICATION.platform.fabricLoaderVersion,
  }),
});

export const KNOWN_GOOD_FABRIC_1201_FIXTURE: PackProofInput = Object.freeze({
  specification: KNOWN_GOOD_FABRIC_1201_SPECIFICATION,
  manifest: KNOWN_GOOD_FABRIC_1201_MANIFEST,
  versions: KNOWN_GOOD_FABRIC_1201_VERSIONS,
});
