import random


dice_faces = ["skull", "witheShield", "blackShield"]


def dice_roll(dice_total, dice_type):
    
    if dice_type == "DC":
        rolling = [random.choice(dice_faces) for _ in range(dice_total)]
        return rolling
    elif dice_type == "DN":
        rolling = [random.randint(1,6) for _ in range(dice_total)]
        return rolling
    else:
        return "this is not a valid dice type"


def check_roll_result(list, typeCount):
    
    if typeCount == "skull":
        count_skull = list.count("skull")
        return count_skull
    elif typeCount == "whiteShield":
        count_white_shield = list.count("whiteShield")
        return count_white_shield
    elif typeCount == "blackShield":
        count_black_shield = list.count("blackShield")
        return count_black_shield
    


def armor_defense(armor, damage_taken):
    if armor >= damage_taken:
        armor = damage_taken 
        total_damage_taken = armor - (damage_taken + (.10*armor))
        return total_damage_taken
    else: 
        total_damage_taken = armor - (damage_taken + (.10*armor))
        return total_damage_taken


def evasion_defense(evasion, accuracy):
    hit_chance = 1.25 * accuracy /(accuracy +((evasion * .2)**0.9))
    print(hit_chance)
    if hit_chance >= 1:
        return True
    else:
        if random.random() <= hit_chance:
            return True
        else:
            return False
    
def block_chance(block_chance):
    if random.random() <= block_chance:
        return True
    else:
        return False
    
    
    

#print(armor_defense(1000, 2000))
print(evasion_defense(1900, 100))