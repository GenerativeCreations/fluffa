import { describe, expect, test } from 'bun:test';
import { ANIMALS, ANIMAL_KEYS, COUNTRIES, animalFor } from '../client/src/state/countries';
import original from './fixtures/registry-original.json';

describe('persisted World Cup registry contract', () => {
  test('preserves every original animal index and national first-five/kit', () => {
    expect(ANIMAL_KEYS.slice(0,67)).toEqual(original.animalKeys);
    original.countries.forEach((c,i) => {
      expect(COUNTRIES[i].name).toBe(c.name);
      expect(COUNTRIES[i].kit).toEqual(c.kit);
      expect(COUNTRIES[i].lineup.slice(0,5)).toEqual(c.lineup);
    });
  });
  test('fields 48 valid distinct elevens with globally unique strikers', () => {
    expect(COUNTRIES).toHaveLength(48);
    expect(ANIMAL_KEYS).toHaveLength(214);
    expect(ANIMAL_KEYS.length).toBeLessThan(256);
    expect(new Set(COUNTRIES.map(c=>c.lineup[9])).size).toBe(48);
    COUNTRIES.forEach((c,i) => {
      expect(c.lineup).toHaveLength(11);
      expect(new Set(c.lineup).size).toBe(11);
      c.lineup.forEach((k,slot) => {
        expect(ANIMALS[k]).toBeDefined();
        expect(animalFor(i,slot)).toBe(ANIMALS[k]);
      });
    });
  });
  test('locks appended country order and resolves the contradictory Korea addition', () => {
    expect(COUNTRIES.slice(24).map(c=>c.name)).toEqual(['Egypt','South Africa','Ivory Coast','Algeria','China','India','Saudi Arabia','Qatar','Iran','Türkiye','Greece','Switzerland','Poland','Sweden','Norway','Iceland','Ireland','New Zealand','Chile','Peru','Jamaica','Ecuador','Thailand','Indonesia']);
    expect(COUNTRIES[12].lineup[4]).toBe('deer');
    expect(COUNTRIES[12].lineup[6]).toBe('waterdeer');
    expect(COUNTRIES[10].lineup[9]).toBe('chihuahua');
    expect(animalFor(0,10)).toBe(ANIMALS.manedwolf);
  });
});
