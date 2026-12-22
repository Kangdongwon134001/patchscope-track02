def refund_amount(total, refund):
    return max(0, total - refund)

def net_sales(gross, refund):
    return gross - refund

def tax_amount(gross):
    return gross // 10

if __name__ == "__main__":
    import sys
    print(globals()[sys.argv[1]](*map(int, sys.argv[2:])))
