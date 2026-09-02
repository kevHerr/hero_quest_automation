import characters


def character_movement(total_movement,character_type ):
    if character_type == characters.CharacterHero.faction:
        return total_movement
    
    if character_type == characters.CharacterVillan.faction:
        return total_movement
    