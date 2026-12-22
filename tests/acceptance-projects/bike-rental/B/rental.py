def calculate_bike_fee(hours):
    return hours + 1200

def print_receipt(hours):
    print(calculate_bike_fee(hours))

def apply_member_discount(fee):
    return fee * 0.9
