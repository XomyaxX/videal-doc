import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alreadyPortable,
  depTypeOfName,
  expandTiles,
  isJunkPath,
  portableRel,
  sequenceMatcher,
  toDataRel,
} from "./blend-paths";

const SC1 = "Scenes/EP_01/SC1";

test("toDataRel: //относительные от папки .blend, оба разделителя", () => {
  assert.equal(toDataRel("//../../../Library/3D/Characters/Glazka/Glazka_rig.blend", SC1), "Library/3D/Characters/Glazka/Glazka_rig.blend");
  assert.equal(toDataRel("//..\\..\\..\\Library\\3D\\Characters\\Glazka\\Glazka_rig.blend", SC1), "Library/3D/Characters/Glazka/Glazka_rig.blend");
  assert.equal(toDataRel("//Textures/SG_SuperSuit_textures/SGSuperSuit_Color2.png", "Library/3D/Characters/Glazka"), "Library/3D/Characters/Glazka/Textures/SG_SuperSuit_textures/SGSuperSuit_Color2.png");
});

test("toDataRel: абсолютные студийные пути (UNC, D:\\Data, /srv/samba)", () => {
  assert.equal(toDataRel("\\\\Win-ig5p3pa35h3\\d\\Data\\Library\\VFX\\System_PortalSwirl.blend", SC1), "Library/VFX/System_PortalSwirl.blend");
  assert.equal(toDataRel("//Win-ig5p3pa35h3/d/Data/Library/VFX/System_PortalSwirl.blend", SC1), "Library/VFX/System_PortalSwirl.blend");
  assert.equal(toDataRel("D:\\Data\\Library\\a.png", SC1), "Library/a.png");
  assert.equal(toDataRel("/srv/samba/share/Data/Library/a.png", SC1), "Library/a.png");
});

test("toDataRel: вне Data → пусто; выход за корень Data → пусто", () => {
  assert.equal(toDataRel("F:/FREELANCE/Videal Media/Materials/Locations/Props/M_Hatt Color.png", SC1), "");
  assert.equal(toDataRel("C:\\Users\\El_Pablo\\Desktop\\x.png", SC1), "");
  assert.equal(toDataRel("/Users/pavel/x.png", SC1), "");
  assert.equal(toDataRel("//../../../../x.png", SC1), "");
});

test("мусорные пути: blenderkit, AppData, Temp, ассеты Blender", () => {
  assert.ok(isJunkPath("//assets.blenderkit.com/assets/4ab2/files/resolution_2K.blend"));
  assert.ok(isJunkPath("//public.blenderkit.com/thumbnails/a.jpg"));
  assert.ok(isJunkPath("C:\\Users\\El_Pablo\\AppData\\Local\\Temp\\copybuffer.blend"));
  assert.ok(isJunkPath("C:/Program Files/Blender Foundation/Blender 5.1/5.1/datafiles/assets/nodes/geometry_nodes_essentials.blend"));
  assert.ok(isJunkPath("F:/SteamLibrary/steamapps/common/Blender/5.2/datafiles/assets/nodes/x.blend"));
  assert.ok(!isJunkPath("//Textures/a.png"));
  assert.equal(toDataRel("//assets.blenderkit.com/assets/x.blend", "Scenes/EP_01/SC5"), "");
});

test("UDIM: токены сохраняются и разворачиваются", () => {
  const rel = toDataRel("//Textures/body.<UDIM>.png", "Library/Ch");
  assert.equal(rel, "Library/Ch/Textures/body.<UDIM>.png");
  assert.deepEqual(expandTiles(rel, [1001, 1002]), ["Library/Ch/Textures/body.1001.png", "Library/Ch/Textures/body.1002.png"]);
  assert.deepEqual(expandTiles("a/t.<UVTILE>.png", [1001, 1012]), ["a/t.u1_v1.png", "a/t.u2_v2.png"]);
  assert.deepEqual(expandTiles("a/t.1001.png", [1001, 1003]), ["a/t.1001.png", "a/t.1003.png"]);
});

test("секвенции: соседние кадры с тем же началом и окончанием", () => {
  const m = sequenceMatcher("smoke_0001.png")!;
  assert.ok(m("smoke_0002.png"));
  assert.ok(m("smoke_10000.png"));
  assert.ok(!m("smoke_0002.exr"));
  assert.ok(!m("fire_0002.png"));
  assert.equal(sequenceMatcher("nonum.png"), null);
});

test("portableRel / alreadyPortable: пути внутри архива", () => {
  assert.equal(portableRel("Scenes/EP_01/SC1/SC1_shot0.blend", "Library/3D/Characters/Glazka/Glazka_rig.blend"), "//../../../Library/3D/Characters/Glazka/Glazka_rig.blend");
  assert.equal(portableRel("Library/Ch/rig.blend", "Library/Ch/Textures/a.png"), "//Textures/a.png");
  assert.ok(alreadyPortable("//..\\..\\..\\Library\\3D\\Characters\\Glazka\\Glazka_rig.blend", "Scenes/EP_01/SC1/SC1_shot0.blend", "Library/3D/Characters/Glazka/Glazka_rig.blend"));
  assert.ok(!alreadyPortable("\\\\Win-ig5p3pa35h3\\d\\Data\\Library\\VFX\\a.blend", "Scenes/EP_01/SC5/SC5_Master.blend", "Library/VFX/a.blend"));
  assert.ok(alreadyPortable("//Textures/b.<UDIM>.png", "Library/Ch/rig.blend", "Library/Ch/Textures/b.<UDIM>.png"));
});

test("depTypeOfName: тип по расширению для запасного поиска", () => {
  assert.equal(depTypeOfName("a.blend"), "libraries");
  assert.equal(depTypeOfName("a.EXR"), "images");
  assert.equal(depTypeOfName("a.wav"), "sounds");
  assert.equal(depTypeOfName("a.mp4"), "movieclips");
  assert.equal(depTypeOfName("a.vdb"), "volumes");
  assert.equal(depTypeOfName("a.abc"), "cache_files");
});
