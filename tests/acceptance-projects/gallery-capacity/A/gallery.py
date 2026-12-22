def remaining_capacity(limit, visitors):
    return limit - visitors


def can_enter(limit, visitors):
    return remaining_capacity(limit, visitors) > 0
