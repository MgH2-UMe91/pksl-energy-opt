// にとよんツール(nitoyon/pokesleep-tool、MIT)の計算部品を、このアプリ用に1つの JS(nito/nito-calc.js)にまとめる入口。
// 元のファイルは、同じ親フォルダに置いた pokesleep-adfree/src(pokesleep-tool の写し。読むだけ・変更しない)。作り方は tools/nito/build.sh。
// ここでは元の関数・データをそのまま外に出すだけで、計算は足さない(つなぎは js/nito-prep.js)。
import pokemons, { getPokemonRarity } from "../../../pokesleep-adfree/src/data/pokemons";
import PokemonIv from "../../../pokesleep-adfree/src/util/PokemonIv";
import Nature from "../../../pokesleep-adfree/src/util/Nature";
import SubSkill from "../../../pokesleep-adfree/src/util/SubSkill";
import SubSkillList from "../../../pokesleep-adfree/src/util/SubSkillList";
import {
	getMaxSkillLevel, getSkillValue, getSkillSubValue, getStockpileStrength,
	getLunarBlessingBerryCount, getDracoMeteorBerryCount, getIngredientDrawIngredients,
	disguiseSuccessRate, presentCandyRate, superLuckIngRate, hyperCutterSuccess,
} from "../../../pokesleep-adfree/src/util/MainSkill";
import { berryBaseStrength, getBerryStrength } from "../../../pokesleep-adfree/src/util/Berry";
import { ingredientStrength } from "../../../pokesleep-adfree/src/util/PokemonRp";
import {
	recipeLevelBonus, expertFavoriteBerryBonus, expertFavoriteIngredientBonus, expertFavoriteIngredientAdditionalBonus,
	expertFavoriteSkillTriggerBonus, expertMainSkillLevelBonus, ggexMainBerrySpeedBonus, ggexNonFavoriteBerrySpeedPenalty,
	cbexMainBerrySpeedBonus, cbexNonFavoriteBerrySpeedPenalty, cbexCarryLimitAdd,
} from "../../../pokesleep-adfree/src/util/PokemonStrength";
import PokemonStrength from "../../../pokesleep-adfree/src/util/PokemonStrength";
import { createStrengthParameter } from "../../../pokesleep-adfree/src/util/StrengthParameter";
import { getFrequencyRateByEnergy, getEnergyRecoveryForCook } from "../../../pokesleep-adfree/src/util/Energy";
import jaPokemons from "../../../pokesleep-adfree/src/i18n/ja/pokemons.json";
import jaData from "../../../pokesleep-adfree/src/i18n/ja/data.json";
import jaSkills from "../../../pokesleep-adfree/src/i18n/ja/skills.json";

// 日本語名の表(説明文は要らないので、名前だけにする)
const skillJa: Record<string, string> = {};
for (const [k, v] of Object.entries((jaSkills as { skills: Record<string, { name?: string }> }).skills)) if (v && v.name) skillJa[k] = v.name;

export const ja = {
	pokemons: (jaPokemons as { pokemons: Record<string, string> }).pokemons,
	ingredients: (jaData as { ingredients: Record<string, string> }).ingredients,
	types: (jaData as { types: Record<string, string> }).types,
	natures: (jaData as { natures: Record<string, string> }).natures,
	subskill: (jaData as { subskill: Record<string, string> }).subskill,
	skills: skillJa,
};
export {
	pokemons, getPokemonRarity, PokemonIv, Nature, SubSkill, SubSkillList,
	getMaxSkillLevel, getSkillValue, getSkillSubValue, getStockpileStrength,
	getLunarBlessingBerryCount, getDracoMeteorBerryCount, getIngredientDrawIngredients,
	disguiseSuccessRate, presentCandyRate, superLuckIngRate, hyperCutterSuccess,
	berryBaseStrength, getBerryStrength, ingredientStrength,
	recipeLevelBonus, expertFavoriteBerryBonus, expertFavoriteIngredientBonus, expertFavoriteIngredientAdditionalBonus,
	expertFavoriteSkillTriggerBonus, expertMainSkillLevelBonus, ggexMainBerrySpeedBonus, ggexNonFavoriteBerrySpeedPenalty,
	cbexMainBerrySpeedBonus, cbexNonFavoriteBerrySpeedPenalty, cbexCarryLimitAdd,
	getFrequencyRateByEnergy, getEnergyRecoveryForCook,
	// テストで、にとよん自身の1匹の計算結果(おてつだい間隔・最大所持数・確率)と突き合わせるため
	PokemonStrength, createStrengthParameter,
};
